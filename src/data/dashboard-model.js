import { strategyDisplayName } from "./strategy-presentation.js";

const STRATEGY_IDS = new Set(["MLG", "TENX"]);
const VIEW_IDS = new Set(["overview", "history", "methodology", "radar"]);
const METHODOLOGY_SECTIONS = new Set(["mlg", "tenx", "performance", "operations"]);
const EVIDENCE_LEVELS = new Set(["HOLD", "PARTIAL", "READY"]);
const EMPTY_LIST = Object.freeze([]);
export const PERFORMANCE_RUN_LIMIT = 24;

function normalizeStrategy(value) {
  const strategy = String(value || "").toUpperCase();
  if (strategy === "APEX") return "MLG";
  return STRATEGY_IDS.has(strategy) ? strategy : "MLG";
}

function normalizeMethodologySection(value) {
  const section = String(value || "").toLowerCase();
  if (section === "apex") return "mlg";
  return METHODOLOGY_SECTIONS.has(section) ? section : "mlg";
}

function decodeSegment(value) {
  try {
    return decodeURIComponent(value || "");
  } catch {
    return "";
  }
}

export function parseHashRoute(hash = "") {
  const path = String(hash).replace(/^#\/?/, "");
  const segments = path.split("/").filter(Boolean).map(decodeSegment);
  const [view, strategyValue, runId, symbol] = segments;

  if (view === "selection" || view === "screener") {
    return {
      view: "selection",
      strategy: normalizeStrategy(strategyValue),
      runId: runId || null,
      symbol: null,
    };
  }

  if (view === "detail" && runId && symbol) {
    return {
      view: "detail",
      strategy: normalizeStrategy(strategyValue),
      runId,
      symbol: String(symbol).toUpperCase(),
    };
  }

  if (view === "performance") {
    return {
      view: "performance",
      strategy: normalizeStrategy(strategyValue),
      runId: null,
      symbol: null,
    };
  }

  if (view === "methodology") {
    const section = normalizeMethodologySection(strategyValue);
    return { view: "methodology", strategy: "MLG", runId: null, symbol: null, section };
  }

  if (VIEW_IDS.has(view)) {
    return { view, strategy: "MLG", runId: null, symbol: null };
  }

  return { view: "overview", strategy: "MLG", runId: null, symbol: null };
}

export function serializeHashRoute(route) {
  const strategy = strategyDisplayName(normalizeStrategy(route?.strategy));
  if (route?.view === "detail" && route.runId && route.symbol) {
    return `#/detail/${strategy}/${encodeURIComponent(route.runId)}/${encodeURIComponent(route.symbol)}`;
  }
  if (route?.view === "selection") {
    const suffix = route.runId ? `/${encodeURIComponent(route.runId)}` : "";
    return `#/selection/${strategy}${suffix}`;
  }
  if (route?.view === "performance") return `#/performance/${strategy}`;
  if (route?.view === "methodology") {
    const section = normalizeMethodologySection(route.section);
    return `#/methodology/${section === "mlg" ? "apex" : section}`;
  }
  if (VIEW_IDS.has(route?.view)) return `#/${route.view}`;
  return "#/overview";
}

export function getEvidenceState(rawStatus) {
  const raw = String(rawStatus || "HOLD: UNKNOWN").trim();
  const [prefix, ...reasonParts] = raw.split(":");
  const level = EVIDENCE_LEVELS.has(prefix.toUpperCase()) ? prefix.toUpperCase() : "HOLD";
  const reason = reasonParts.join(":").trim() || (level === "READY" ? "VALIDATED" : "UNKNOWN");
  const copy = {
    HOLD: {
      label: "성과 근거 보류",
      description: "검증 기준을 충족할 때까지 성과 수치를 공개하지 않습니다.",
    },
    PARTIAL: {
      label: "성과 근거 일부 준비",
      description: "검증을 통과한 관측 기간만 제한적으로 공개합니다.",
    },
    READY: {
      label: "성과 근거 준비됨",
      description: "보관된 관측 이력과 무결성 검증을 통과한 성과입니다.",
    },
  }[level];

  return { raw, level, reason, ...copy };
}

export function getPerformanceState(performance, legacyEvidenceStatus) {
  const status = String(performance?.status || "").toUpperCase();
  const isExactContract = ["PENDING", "PARTIAL", "READY", "HOLD"].includes(status)
    && Array.isArray(performance?.horizon_statuses);
  if (!isExactContract) {
    const legacy = getEvidenceState(legacyEvidenceStatus);
    return {
      ...legacy,
      raw: `HOLD: LEGACY_PERFORMANCE_CONTRACT (${legacy.raw})`,
      level: "HOLD",
      reason: "LEGACY_PERFORMANCE_CONTRACT",
      label: "성과 근거 보류",
      description: "구 성과 계약은 상태별 검증 근거가 없어 수치를 공개하지 않습니다.",
      evaluatedAt: null,
      horizonStatuses: [],
      isExactContract: false,
    };
  }

  const level = status === "READY" ? "READY" : status === "PARTIAL" ? "PARTIAL" : "HOLD";
  const evidence = getEvidenceState(`${level}: ${performance.reason_code || status}`);
  return {
    ...evidence,
    raw: `${status}: ${performance.reason_code || status}`,
    evaluatedAt: performance.evaluated_at,
    horizonStatuses: performance.horizon_statuses,
    isExactContract: true,
  };
}

export function getVerifiedAggregate(performance, strategy, horizon) {
  const state = getPerformanceState(performance, "HOLD: UNKNOWN");
  if (!["READY", "PARTIAL"].includes(state.level)) return null;
  const normalizedHorizon = String(horizon).toLowerCase();
  const horizonStatus = state.horizonStatuses.find(
    (item) => item.strategy === strategy
      && String(item.horizon).toLowerCase() === normalizedHorizon
      && item.status === "VERIFIED",
  );
  if (!horizonStatus) return null;
  return (performance?.aggregates || []).find(
    (item) => item.strategy === strategy
      && String(item.horizon).toLowerCase() === normalizedHorizon
      && item.status === "VERIFIED",
  ) || null;
}


function performanceCellRows(container, strategy, horizon, status) {
  const normalized = String(horizon).toLowerCase();
  return (container || []).filter(
    (item) => item.strategy === strategy
      && String(item.horizon).toLowerCase() === normalized
      && item.status === status,
  );
}

function keyedUnion(olderRows, newerRows, keyFor) {
  const rows = new Map();
  olderRows.forEach((row) => rows.set(keyFor(row), row));
  newerRows.forEach((row) => rows.set(keyFor(row), row));
  return [...rows.values()];
}

function mean(values) {
  return values.reduce((total, value) => total + Number(value), 0) / values.length;
}

/**
 * Reconciles the disjoint repository-bound and verified performance histories.
 * Verified rows win if the same run is ever present in both evidence tiers.
 * TENX deliberately excludes reconstructed history: its benchmark restarts at TENX2.
 */
export function getUnifiedPerformanceCell(performance, backcast, strategy, horizon, scope = "history") {
  const normalized = String(horizon).toLowerCase();
  const officialAggregate = getVerifiedAggregate(performance, strategy, normalized);
  const officialRuns = officialAggregate
    ? performanceCellRows(performance?.run_series, strategy, normalized, "VERIFIED")
    : [];
  const officialSignals = officialAggregate
    ? performanceCellRows(performance?.signals, strategy, normalized, "VERIFIED")
    : [];
  const includeBackcast = strategy !== "TENX";
  const reconstructedAggregate = includeBackcast
    ? (backcast?.aggregates || []).find(
      (item) => item.strategy === strategy
        && String(item.horizon).toLowerCase() === normalized
        && item.status === "RECONSTRUCTED",
    ) || null
    : null;
  const reconstructedRuns = reconstructedAggregate
    ? performanceCellRows(backcast?.run_series, strategy, normalized, "RECONSTRUCTED")
    : [];
  const reconstructedSignals = reconstructedAggregate
    ? performanceCellRows(backcast?.signals, strategy, normalized, "RECONSTRUCTED")
    : [];

  let runSeries = keyedUnion(
    reconstructedRuns,
    officialRuns,
    (row) => String(row.run_id),
  ).sort((a, b) => String(a.report_date).localeCompare(String(b.report_date))
    || String(a.run_id).localeCompare(String(b.run_id), "en", { numeric: true }));
  let signals = keyedUnion(
    reconstructedSignals,
    officialSignals,
    (row) => String(row.run_id) + ":" + String(row.signal_id),
  );
  // Cap completed, reconciled runs independently for each strategy and horizon.
  // Keep archive inputs intact; all displayed statistics share this selection.
  if (scope === "history") {
    runSeries = runSeries.slice(-PERFORMANCE_RUN_LIMIT);
    const selectedRunIds = new Set(runSeries.map((run) => String(run.run_id)));
    signals = signals.filter((signal) => selectedRunIds.has(String(signal.run_id)));
  }
  // Older verified payloads put the actual investment dates on signals only.
  runSeries = runSeries.map((run) => {
    const members = signals.filter((signal) => String(signal.run_id) === String(run.run_id));
    const entries = [...new Set(members.map((signal) => signal.entry_session).filter(Boolean))];
    const exits = [...new Set(members.map((signal) => signal.measurement_session).filter(Boolean))];
    return {
      ...run,
      entry_session: run.entry_session || (entries.length === 1 ? entries[0] : null),
      measurement_session: run.measurement_session || (exits.length === 1 ? exits[0] : null),
    };
  });
  if (scope === "latest" && runSeries.length) {
    const latest = [...runSeries].sort((a, b) =>
      String(b.measurement_session || "").localeCompare(String(a.measurement_session || ""))
      || String(b.entry_session || "").localeCompare(String(a.entry_session || ""))
      || String(b.report_date).localeCompare(String(a.report_date))
      || String(b.run_id).localeCompare(String(a.run_id)),
    )[0];
    // Never label an undated result as a recent measurement.
    if (!latest.entry_session || !latest.measurement_session) {
      return { aggregate: null, runSeries: [], signals: [], source: null,
        horizonStatus: { status: "HOLD", reason_code: "MEASUREMENT_DATES_MISSING" } };
    }
    runSeries = [latest];
    signals = signals.filter((signal) => String(signal.run_id) === String(latest.run_id));
  }
  const hasOfficial = runSeries.some((row) => row.status === "VERIFIED");
  const hasReconstructed = runSeries.some((row) => row.status === "RECONSTRUCTED");
  const source = hasOfficial && hasReconstructed
    ? "MIXED"
    : hasOfficial
      ? "VERIFIED"
      : hasReconstructed
        ? "RECONSTRUCTED"
        : null;
  const officialStatus = (performance?.horizon_statuses || []).find(
    (item) => item.strategy === strategy
      && String(item.horizon).toLowerCase() === normalized,
  ) || null;
  const reconstructedStatus = includeBackcast
    ? (backcast?.horizon_statuses || []).find(
      (item) => item.strategy === strategy
        && String(item.horizon).toLowerCase() === normalized,
    ) || null
    : null;

  if (!runSeries.length) {
    const blockingStatus = [officialStatus, reconstructedStatus].find(
      (status) => status?.status === "HOLD" && status.reason_code !== "SIGNAL_AVAILABILITY_PROXY",
    );
    return {
      horizonStatus: blockingStatus || (officialStatus?.reason_code === "SIGNAL_AVAILABILITY_PROXY" && reconstructedStatus
        ? reconstructedStatus
        : officialStatus || reconstructedStatus),
      aggregate: null,
      runSeries,
      signals,
      source: null,
    };
  }

  const measurementSessions = [
    ...runSeries.map((row) => row.measurement_session),
  ].filter(Boolean);
  const underlyingSignalCount = signals.length
    || runSeries.reduce((total, row) => total + Number(row.signal_count || 0), 0);
  const aggregate = {
    strategy,
    horizon: normalized,
    equal_weight_return: mean(runSeries.map((row) => row.strategy_return)),
    qqq_equal_weight_return: mean(runSeries.map((row) => row.qqq_return)),
    equal_weight_excess_return: mean(runSeries.map((row) => row.excess_return)),
    count: runSeries.length,
    run_count: runSeries.length,
    underlying_signal_count: underlyingSignalCount,
    portfolio_view: officialAggregate?.portfolio_view
      || reconstructedAggregate?.portfolio_view
      || "run_equal_weight",
    qqq_win_rate: mean(runSeries.map((row) => Number(row.excess_return) > 0 ? 1 : 0)),
    positive_rate: mean(runSeries.map((row) => Number(row.strategy_return) > 0 ? 1 : 0)),
    measurement_session_max: measurementSessions.sort().at(-1) || null,
    status: source,
  };
  return {
    horizonStatus: {
      strategy,
      horizon: normalized,
      status: source,
      complete_run_count: runSeries.length,
      underlying_signal_count: underlyingSignalCount,
      measurement_session_max: aggregate.measurement_session_max,
      reason_code: source === "MIXED"
        ? "VERIFIED_AND_RECONSTRUCTED_RUNS_AVAILABLE"
        : source === "VERIFIED"
          ? officialStatus?.reason_code
          : reconstructedStatus?.reason_code,
    },
    aggregate,
    runSeries,
    signals,
    source,
  };
}

function runTimestamp(run) {
  const value = Date.parse(run?.report_created_at || run?.report_date || "");
  return Number.isFinite(value) ? value : 0;
}

export function sortRunsNewestFirst(runs) {
  return [...(runs || [])].sort((a, b) => runTimestamp(b) - runTimestamp(a));
}

export function getRunRecommendations(recommendations, strategy, runId) {
  return (recommendations || [])
    .filter((item) => item.strategy === strategy && String(item.run_id) === String(runId))
    .sort((a, b) => Number(a.recommendation_rank) - Number(b.recommendation_rank));
}

function runIndexKey(strategy, runId) {
  return `${String(strategy || "").toUpperCase()}:${String(runId)}`;
}

function recommendationIndexKey(strategy, runId, symbol) {
  return `${runIndexKey(strategy, runId)}:${String(symbol || "").toUpperCase()}`;
}

function symbolIndexKey(strategy, symbol) {
  return `${String(strategy || "").toUpperCase()}:${String(symbol || "").toUpperCase()}`;
}

function optionalNumber(value) {
  return value === null || value === undefined || value === "" || !Number.isFinite(Number(value))
    ? null
    : Number(value);
}

function makeTransition(status, run, recommendation, previousRecommendation, missingRunCount, streak, isBaseline = false) {
  const currentRank = optionalNumber(recommendation?.recommendation_rank);
  const currentScore = optionalNumber(recommendation?.score);
  const previousRank = optionalNumber(previousRecommendation?.recommendation_rank);
  const previousScore = optionalNumber(previousRecommendation?.score);
  const rankingBasisChanged = run.strategy === "TENX" && Boolean(recommendation && previousRecommendation)
    && (recommendation.ranking_basis ?? "quantitative_score") !== (previousRecommendation.ranking_basis ?? "quantitative_score");
  const scoreBasisChanged = rankingBasisChanged || run.strategy === "TENX" && Boolean(recommendation) && Boolean(previousRecommendation)
    && recommendation?.detail?.score_breakdown?.score_name
      !== previousRecommendation?.detail?.score_breakdown?.score_name;
  return Object.freeze({
    status,
    strategy: run.strategy,
    symbol: recommendation?.symbol || previousRecommendation?.symbol,
    companyName: recommendation?.company_name || previousRecommendation?.company_name || null,
    runId: String(run.run_id),
    reportCreatedAt: run.report_created_at,
    reportDate: run.report_date || null,
    recommendation: recommendation || null,
    previousRunId: previousRecommendation ? String(previousRecommendation.run_id) : null,
    currentRank,
    currentScore,
    previousRank,
    previousScore,
    rankDelta: currentRank === null || previousRank === null ? null : previousRank - currentRank,
    scoreDelta: scoreBasisChanged || currentScore === null || previousScore === null ? null : currentScore - previousScore,
    scoreBasisChanged,
    rankingBasisChanged,
    isBaseline,
    missingRunCount,
    streak,
  });
}

/**
 * Builds the lookup tables used by the dashboard once per decrypted payload.
 * Map keys use `STRATEGY:RUN_ID` and `STRATEGY:RUN_ID:SYMBOL` respectively.
 */
export function createDashboardIndex(payload = {}) {
  const runs = Object.freeze(sortRunsNewestFirst(payload.runs || []));
  const recommendations = payload.recommendations || [];
  const runsByStrategy = new Map();
  const runByKey = new Map();
  const recommendationsByRun = new Map();
  const recommendationByRunSymbol = new Map();
  const stockBriefingByRunSymbol = new Map();
  const runChangesByKey = new Map();
  const symbolTimelineByStrategySymbol = new Map();
  const historySearchTextByRun = new Map();

  STRATEGY_IDS.forEach((strategy) => runsByStrategy.set(strategy, []));
  runs.forEach((run) => {
    const key = runIndexKey(run.strategy, run.run_id);
    runByKey.set(key, run);
    recommendationsByRun.set(key, []);
    if (!runsByStrategy.has(run.strategy)) runsByStrategy.set(run.strategy, []);
    runsByStrategy.get(run.strategy).push(run);
  });

  recommendations.forEach((recommendation) => {
    const key = runIndexKey(recommendation.strategy, recommendation.run_id);
    if (!recommendationsByRun.has(key)) recommendationsByRun.set(key, []);
    recommendationsByRun.get(key).push(recommendation);
    recommendationByRunSymbol.set(
      recommendationIndexKey(recommendation.strategy, recommendation.run_id, recommendation.symbol),
      recommendation,
    );
  });

  for (const report of payload.stock_briefings || []) {
    for (const entry of report.entries) {
      stockBriefingByRunSymbol.set(recommendationIndexKey(report.strategy, report.run_id, entry.symbol), entry);
    }
  }

  runsByStrategy.forEach((strategyRuns, strategy) => {
    const frozenRuns = Object.freeze([...strategyRuns]);
    runsByStrategy.set(strategy, frozenRuns);
    const chronologicalRuns = [...frozenRuns].reverse();
    let previousRecommendations = new Map();
    const lastSeen = new Map();
    const streakBySymbol = new Map();
    const timelineEventsBySymbol = new Map();

    chronologicalRuns.forEach((run, runIndex) => {
      const key = runIndexKey(strategy, run.run_id);
      const sortedRecommendations = Object.freeze(
        [...(recommendationsByRun.get(key) || [])]
          .sort((a, b) => Number(a.recommendation_rank) - Number(b.recommendation_rank)),
      );
      recommendationsByRun.set(key, sortedRecommendations);
      const currentRecommendations = new Map(
        sortedRecommendations.map((recommendation) => [String(recommendation.symbol).toUpperCase(), recommendation]),
      );
      const added = [];
      const removed = [];
      const retained = [];
      const newSymbols = [];
      const reenteredSymbols = [];
      const transitions = [];

      sortedRecommendations.forEach((recommendation) => {
        const symbol = String(recommendation.symbol).toUpperCase();
        const immediatePrevious = previousRecommendations.get(symbol) || null;
        const priorAppearance = lastSeen.get(symbol) || null;
        const status = immediatePrevious ? "RETAINED" : priorAppearance ? "RE-ENTRY" : "NEW";
        const missingRunCount = priorAppearance ? Math.max(0, runIndex - priorAppearance.runIndex - 1) : 0;
        const streak = immediatePrevious ? (streakBySymbol.get(symbol) || 0) + 1 : 1;
        const transition = makeTransition(
          status,
          run,
          recommendation,
          immediatePrevious || priorAppearance?.recommendation || null,
          missingRunCount,
          streak,
          runIndex === 0,
        );
        transitions.push(transition);
        if (!timelineEventsBySymbol.has(symbol)) timelineEventsBySymbol.set(symbol, []);
        timelineEventsBySymbol.get(symbol).push(transition);
        if (status === "RETAINED") retained.push(symbol);
        else {
          added.push(symbol);
          if (status === "NEW") newSymbols.push(symbol);
          else reenteredSymbols.push(symbol);
        }
        streakBySymbol.set(symbol, streak);
        lastSeen.set(symbol, { runIndex, recommendation });
      });

      [...previousRecommendations.entries()]
        .filter(([symbol]) => !currentRecommendations.has(symbol))
        .sort(([, left], [, right]) => Number(left.recommendation_rank) - Number(right.recommendation_rank))
        .forEach(([symbol, previousRecommendation]) => {
          const transition = makeTransition(
            "EXIT",
            run,
            null,
            previousRecommendation,
            1,
            streakBySymbol.get(symbol) || 0,
          );
          removed.push(symbol);
          transitions.push(transition);
          if (!timelineEventsBySymbol.has(symbol)) timelineEventsBySymbol.set(symbol, []);
          timelineEventsBySymbol.get(symbol).push(transition);
          streakBySymbol.set(symbol, 0);
        });

      runChangesByKey.set(key, Object.freeze({
        previousRunId: runIndex ? String(chronologicalRuns[runIndex - 1].run_id) : null,
        added: Object.freeze(added),
        removed: Object.freeze(removed),
        retained: Object.freeze(retained),
        newSymbols: Object.freeze(newSymbols),
        reenteredSymbols: Object.freeze(reenteredSymbols),
        transitions: Object.freeze(transitions),
        isBaseline: runIndex === 0,
      }));
      previousRecommendations = currentRecommendations;
    });

    timelineEventsBySymbol.forEach((events, symbol) => {
      const selectedEvents = events.filter((event) => event.status !== "EXIT");
      const newestRun = frozenRuns[0] || null;
      const newestRecommendation = newestRun
        ? recommendationByRunSymbol.get(recommendationIndexKey(strategy, newestRun.run_id, symbol))
        : null;
      symbolTimelineByStrategySymbol.set(symbolIndexKey(strategy, symbol), Object.freeze({
        strategy,
        symbol,
        totalRunCount: frozenRuns.length,
        selectedRunCount: selectedEvents.length,
        currentStreak: newestRecommendation ? (selectedEvents.at(-1)?.streak || 0) : 0,
        maxStreak: selectedEvents.reduce((maximum, event) => Math.max(maximum, event.streak), 0),
        firstSeenRunId: selectedEvents.length ? selectedEvents[0].runId : null,
        latestSeenRunId: selectedEvents.length ? selectedEvents.at(-1).runId : null,
        entries: Object.freeze([...events].reverse()),
      }));
    });
  });

  recommendationsByRun.forEach((items, key) => {
    if (!Object.isFrozen(items)) recommendationsByRun.set(key, Object.freeze([...items]));
  });
  runs.forEach((run) => {
    const key = runIndexKey(run.strategy, run.run_id);
    const recommendationText = (recommendationsByRun.get(key) || []).flatMap((item) => (
      [item.symbol, item.company_name || ""]
    ));
    const transitionText = (runChangesByKey.get(key)?.transitions || []).flatMap((item) => (
      [item.symbol, item.companyName || "", item.status]
    ));
    historySearchTextByRun.set(key, [
      run.strategy,
      strategyDisplayName(run.strategy),
      run.run_id,
      run.report_created_at,
      run.report_date || "",
      ...recommendationText,
      ...transitionText,
    ].join(" ").toUpperCase());
  });

  return Object.freeze({
    runs,
    runsByStrategy,
    runByKey,
    recommendationsByRun,
    recommendationByRunSymbol,
    stockBriefingByRunSymbol,
    runChangesByKey,
    symbolTimelineByStrategySymbol,
    historySearchTextByRun,
  });
}

export function getIndexedRunRecommendations(index, strategy, runId) {
  return index?.recommendationsByRun?.get(runIndexKey(strategy, runId)) || EMPTY_LIST;
}

export function getIndexedRecommendation(index, strategy, runId, symbol) {
  return index?.recommendationByRunSymbol?.get(recommendationIndexKey(strategy, runId, symbol)) || null;
}

export function getIndexedStockBriefing(index, strategy, runId, symbol) {
  return index.stockBriefingByRunSymbol.get(recommendationIndexKey(strategy, runId, symbol)) || null;
}

export function getIndexedRunChanges(index, strategy, runId) {
  return index?.runChangesByKey?.get(runIndexKey(strategy, runId)) || null;
}

export function getSymbolTimeline(index, strategy, symbol) {
  return index?.symbolTimelineByStrategySymbol?.get(symbolIndexKey(strategy, symbol)) || Object.freeze({
    strategy: String(strategy || "").toUpperCase(),
    symbol: String(symbol || "").toUpperCase(),
    totalRunCount: index?.runsByStrategy?.get(String(strategy || "").toUpperCase())?.length || 0,
    selectedRunCount: 0,
    currentStreak: 0,
    maxStreak: 0,
    firstSeenRunId: null,
    latestSeenRunId: null,
    entries: EMPTY_LIST,
  });
}

export function securitySearchTerms(query) {
  return String(query || "").normalize("NFKC").trim().toUpperCase().split(/\s+/).map((term) => term.replace(/^\$/, "")).filter(Boolean);
}

// Explain a run search hit with the actual security, including exit-only records.
export function getHistorySearchMatches(index, run, query) {
  const terms = securitySearchTerms(query);
  if (!terms.length) return EMPTY_LIST;
  const transitions = getIndexedRunChanges(index, run.strategy, run.run_id)?.transitions || [];
  const metadata = `${run.strategy} ${strategyDisplayName(run.strategy)} ${run.run_id} ${run.report_date || ""} ${run.report_created_at || ""}`.toUpperCase();
  return transitions.filter((item) => {
    const security = `${item.symbol} ${item.companyName || ""}`.toUpperCase();
    const haystack = `${security} ${metadata} ${item.status}`;
    return terms.some((term) => security.includes(term)) && terms.every((term) => haystack.includes(term));
  });
}

export function searchHistoryRuns(index, { strategy = "ALL", query = "" } = {}) {
  if (!index?.runs) return EMPTY_LIST;
  const requestedStrategy = String(strategy || "ALL").toUpperCase();
  const normalizedStrategy = requestedStrategy === "APEX" ? "MLG" : requestedStrategy;
  const terms = securitySearchTerms(query);
  if (normalizedStrategy === "ALL" && !terms.length) return index.runs;
  return index.runs.filter((run) => {
    if (normalizedStrategy !== "ALL" && run.strategy !== normalizedStrategy) return false;
    if (!terms.length) return true;
    const haystack = index.historySearchTextByRun.get(runIndexKey(run.strategy, run.run_id)) || "";
    return terms.every((term) => haystack.includes(term));
  });
}

/**
 * Returns the newest matching appearance for each strategy/security pair.
 * The dashboard uses this compact result set for its global security search,
 * while the history search remains run-oriented.
 */
export function searchSecurities(index, query, limit = 8) {
  if (!index?.runs) return EMPTY_LIST;
  const terms = String(query || "").trim().toUpperCase().split(/\s+/).filter(Boolean);
  if (!terms.length || !Number.isInteger(limit) || limit <= 0) return EMPTY_LIST;

  const seen = new Set();
  const results = [];
  for (const run of index.runs) {
    const recommendations = getIndexedRunRecommendations(index, run.strategy, run.run_id);
    for (const recommendation of recommendations) {
      const symbol = String(recommendation.symbol || "").toUpperCase();
      const key = `${run.strategy}:${symbol}`;
      if (seen.has(key)) continue;
      const haystack = [
        symbol,
        recommendation.company_name || "",
        run.strategy,
        strategyDisplayName(run.strategy),
      ].join(" ").toUpperCase();
      if (!terms.every((term) => haystack.includes(term))) continue;
      seen.add(key);
      results.push(Object.freeze({
        strategy: run.strategy,
        runId: String(run.run_id),
        reportDate: run.report_date || String(run.report_created_at || "").slice(0, 10),
        symbol,
        companyName: recommendation.company_name || null,
        rank: recommendation.recommendation_rank,
        score: recommendation.score,
      }));
      if (results.length >= limit) return Object.freeze(results);
    }
  }
  return Object.freeze(results);
}

export function resolveSelectedRun(runs, strategy, runId) {
  const strategyRuns = sortRunsNewestFirst((runs || []).filter((item) => item.strategy === strategy));
  const latestRun = strategyRuns[0] || null;
  if (runId === null || runId === undefined) {
    return { latestRun, currentRun: latestRun, requestedRunMissing: false };
  }
  const currentRun = strategyRuns.find((item) => String(item.run_id) === String(runId)) || null;
  return {
    latestRun,
    currentRun,
    requestedRunMissing: Boolean(latestRun && !currentRun),
  };
}

export function summarizeRunChanges(runs, recommendations, run) {
  if (!run) return null;
  const sameStrategy = sortRunsNewestFirst((runs || []).filter((item) => item.strategy === run.strategy));
  const currentIndex = sameStrategy.findIndex((item) => String(item.run_id) === String(run.run_id));
  const previousRun = currentIndex >= 0 ? sameStrategy[currentIndex + 1] : null;
  const currentSymbols = new Set(
    getRunRecommendations(recommendations, run.strategy, run.run_id).map((item) => item.symbol),
  );

  if (!previousRun) {
    return {
      previousRunId: null,
      added: [...currentSymbols],
      removed: [],
      retained: [],
      isBaseline: true,
    };
  }

  const previousSymbols = new Set(
    getRunRecommendations(recommendations, previousRun.strategy, previousRun.run_id).map((item) => item.symbol),
  );
  return {
    previousRunId: String(previousRun.run_id),
    added: [...currentSymbols].filter((symbol) => !previousSymbols.has(symbol)),
    removed: [...previousSymbols].filter((symbol) => !currentSymbols.has(symbol)),
    retained: [...currentSymbols].filter((symbol) => previousSymbols.has(symbol)),
    isBaseline: false,
  };
}

export function getPreviousRecommendation(runs, recommendations, currentRun, symbol) {
  if (!currentRun || !symbol) return null;
  const sameStrategy = sortRunsNewestFirst((runs || []).filter((item) => item.strategy === currentRun.strategy));
  const currentIndex = sameStrategy.findIndex((item) => String(item.run_id) === String(currentRun.run_id));
  if (currentIndex < 0) return null;
  for (let index = currentIndex + 1; index < sameStrategy.length; index += 1) {
    const previous = (recommendations || []).find(
      (item) => item.strategy === currentRun.strategy
        && String(item.run_id) === String(sameStrategy[index].run_id)
        && item.symbol === symbol,
    );
    if (previous) return { run: sameStrategy[index], recommendation: previous };
  }
  return null;
}

export function parseLegacyRiskFlags(raw) {
  if (!raw) return [];
  return String(raw)
    .split("|")
    .map((entry) => {
      const separator = entry.indexOf("=");
      if (separator < 0) return { label: "NOTE", value: entry.trim(), tone: "neutral" };
      return {
        label: entry.slice(0, separator).trim().replaceAll("_", " ").toUpperCase(),
        value: entry.slice(separator + 1).trim(),
        tone: "neutral",
      };
    })
    .filter((item) => item.value);
}

function cleanEvidenceValue(value) {
  const text = String(value || "").trim();
  if (!text || /증거 신호\s*0개/.test(text)) return null;
  const segments = text.split("|").map((segment) => segment.trim()).filter(Boolean);
  const useful = segments.filter((segment) => !/\bN\/A\b/i.test(segment) && segment !== "—");
  return useful.length ? useful.join(" | ") : null;
}

// Display-only translations. Preserve stored numbers and never calculate scores here.
export function readableTenxText(value) {
  return String(value || "")
    .replace(/^V=[^;]+; /, "")
    .replace(/; V는 비용률 없는 가격부담 계수[^;]*/, "")
    .replaceAll("가격입력 결측 사전값 적용", "가격 자료가 없어 점수 계산에 기본값을 사용했습니다")
    .replaceAll("42GV", "성장").replaceAll("33GY", "가격").replaceAll("25GCV", "현금")
    .replaceAll("FY1: 실제 기준 FY 대비 전망비율", "첫 전망연도")
    .replaceAll("FY2: 실제 기준 FY 대비 전망비율", "다음 전망연도")
    .replaceAll("애널리스트 전망비율이며 회사 가이던스 아님", "애널리스트 기준연도 대비 예상 매출 증가율")
    .replaceAll("연간 CAGR", "연평균 매출 성장")
    .replaceAll("GP CAGR", "연평균 매출총이익 성장")
    .replaceAll("주당 GP", "주당 매출총이익")
    .replaceAll("/ GP", "/ 매출총이익")
    .replaceAll("주주귀속현금 아님", "주주에게 돌아가는 현금과는 다릅니다");
}

const MLG_DISPLAY = {
  "AI 인프라/플랫폼 수요와 컨센서스 성장 확인": "AI 인프라와 플랫폼 수요가 있고, 애널리스트들은 실적 성장을 예상합니다.",
  "컨센서스 기반 성장 가속 확인": "애널리스트들은 매출과 주당순이익이 늘어날 것으로 봅니다.",
  "목표가 업사이드와 실적 개선 기대": "애널리스트 목표가가 현재 주가보다 높고, 실적 개선이 기대됩니다.",
  "퀄리티 지표와 성장 전망 확인": "사업의 경쟁력과 실적 성장 전망을 함께 봤습니다.",
  "퀄리티": "실적과 경쟁력",
  "밸류에이션": "주가 수준",
  "밸류에이션 부담": "실적 대비 높은 주가",
  "목표가 업사이드 제한": "현재 주가와 목표가의 차이가 작음",
  "최근 이벤트 리스크 점검 필요": "최근 사업 소식에 유의",
  "경기민감 성장률 변동성": "경기 변화에 따른 성장률 변동",
  "성장률 둔화와 밸류에이션 리스크": "성장률 둔화와 주가 부담",
};

function readableMlgText(value) {
  if (Object.hasOwn(MLG_DISPLAY, value)) return MLG_DISPLAY[value];
  return value?.replaceAll("12개월 FW PE", "향후 12개월 예상 이익 대비 주가")
    .replaceAll("업사이드 ", "목표가와 현재 주가 차이 ")
    .replaceAll("EPS ", "주당순이익 ")
    .replaceAll("Moat ", "경쟁 우위 ")
    .replaceAll("D/E ", "자기자본 대비 부채 ")
    .replaceAll("FCF 흑자", "잉여현금흐름이 0보다 큼")
    .replaceAll("FCF 확인 필요", "잉여현금흐름 확인 필요") ?? value;
}

// Split stored display facts only: no arithmetic, assumptions, or rescoring.
export function compactTenxFacts(detail) {
  const growth = [];
  const points = [];
  for (const driver of detail.drivers || []) {
    if (driver.code === "price_exposure") {
      const matches = [...driver.value.matchAll(/(42GV|33GY|25GCV)\s+([\d.]+)점/g)];
      if (matches.length === 3) {
        for (const [, code, value] of matches) {
          points.push({label: {"42GV": "성장 기여", "33GY": "가격 기여", "25GCV": "현금 기여"}[code], value: `${value}점`});
        }
        if (driver.value.includes("가격입력 결측")) points.push({label: "자료 상태", value: "가격 자료가 없어 점수 계산에 기본값을 사용했습니다."});
      } else points.push({...driver, value: readableTenxText(driver.value), basis: null});
    } else {
      const text = readableTenxText(driver.value);
      // Known metric clauses retain their original periods and denominators.
      if (driver.code === "growth") {
        const parts = text.split(";").map((value) => value.trim()).filter(Boolean);
        growth.push(...parts.map((value) => {
          const match = value.match(/^(연평균 (?:매출|매출총이익) 성장)\s+(.+)$/);
          return match ? {label: match[1], value: match[2]} : {label: driver.label, value};
        }));
      } else if (driver.code === "per_share_growth") {
        growth.push({label: "주당 성장 · 전년 대비", value: text.split(";").slice(0, 2).join(" · ")});
      } else if (driver.code === "cash_support") {
        growth.push({label: "조정 영업현금 / 매출총이익", value: text.replace(/^.*?\(2년 합계 참고값\)\s*/, "2년 합계 ").split(";")[0]});
      } else if (driver.code === "tenbagger_path" && driver.label === "5년 10배 요구부담") {
        growth.push({...driver, label: "5년 뒤 주가 10배에 필요한 실적", value: text, basis: null});
      } else growth.push({...driver, value: text, basis: null});
    }
  }
  if (detail.catalyst) growth.push({label: "매출 전망 · 애널리스트 기준연도 대비", value: readableTenxText(detail.catalyst).replace(/\s*— 애널리스트 기준연도 대비 예상 매출 증가율$/, "")});
  return {growth, points};
}

export function isWatchCandidate(verdict) {
  return ["WATCH", "AUDIT", "CAUTION", "관찰 후보", "주의 후보"]
    .includes(String(verdict || "").trim().toUpperCase());
}

const MLG_WATCH_REASONS = new Map([
  ["정책/보조금 민감도", "정책이나 보조금이 바뀌면 수요와 실적에 영향을 받을 수 있습니다."],
  ["제품 집중도", "일부 제품에 실적이 크게 좌우될 수 있습니다."],
  ["낮은 기저 EPS 반등", "지난 이익이 낮았던 영향으로 성장률이 실제 회복세보다 높아 보일 수 있습니다."],
  ["경기민감 피크 가능성", "경기가 꺾이면 최근의 높은 이익률을 유지하기 어려울 수 있습니다."],
  ["ADR/ADS 구조 확인", "미국 예탁증서의 거래 구조를 추가로 확인할 필요가 있습니다."],
  ["핵심 데이터 신뢰도 확인", "핵심 실적 자료를 충분히 검증하지 못했습니다."],
  ["ADR 여부 확인", "미국 예탁증서 여부가 확정되지 않았습니다."],
  ["코어 후보 조건 일부 미달", "핵심 후보의 추가 조건을 일부 충족하지 못했습니다."],
]);

export function candidateReason(recommendation, detail) {
  if (!isWatchCandidate(recommendation.verdict)) return null;
  const risk = recommendation.strategy === "MLG" && detail.hasRichDetail
    ? detail.risks.find(item => item.code === "primary_risk" && item.basis === "선정 당시 기록")
    : null;
  const reasons = risk?.label.split(",").map(label => MLG_WATCH_REASONS.get(label.trim()));
  return reasons?.length && reasons.every(Boolean)
    ? reasons.join(" ")
    : "이 회차에는 후보 유형의 세부 이유가 기록되지 않았습니다.";
}

export function getRecommendationDetail(recommendation) {
  if (!recommendation) return null;
  const rich = recommendation.detail && typeof recommendation.detail === "object"
    ? recommendation.detail
    : {};
  const isComplete = rich.contract_version === "recommendation_detail_v1" && rich.status === "complete";
  if (!isComplete) {
    return {
      summary: "선정 당시 순위·점수·가격·유의점을 볼 수 있습니다.",
      catalyst: null,
      drivers: [],
      risks: parseLegacyRiskFlags(recommendation.risk_flags),
      metrics: [],
      timing: null,
      scoreBreakdown: null,
      detailProvenance: null,
      hasRichDetail: false,
    };
  }

  const display = recommendation.strategy === "MLG" ? readableMlgText : (value) => value;
  const drivers = (rich.drivers || []).map((item) => ({
    label: display(item.label),
    value: display(cleanEvidenceValue(item.value)),
    basis: item.basis === "deterministic_public_formatter" ? "선정 당시 기록" : null,
    code: item.code,
    format: item.format,
  })).filter((item) => item.value);
  const risks = (rich.risks || []).map((item) => ({
    label: item.label,
    value: display(item.category),
    basis: ["deterministic_public_label", "deterministic_public_formatter"].includes(item.basis)
      ? "선정 당시 기록" : null,
    code: item.code,
  }));
  const timingMetrics = [
    ["RSI14", rich.timing?.rsi14],
    ["HEAT", rich.timing?.heat],
    ["WARNING", rich.timing?.warning],
    ["PRICE AS OF", rich.timing?.price_as_of],
  ].filter(([, value]) => value !== null && value !== undefined && value !== "")
    .map(([label, value]) => ({ label, value: String(value), basis: "TIMING" }));
  const scoreMetrics = [
    rich.score_breakdown?.total !== null && rich.score_breakdown?.total !== undefined ? {
      label: rich.score_breakdown.score_name,
      value: String(rich.score_breakdown.total),
      basis: "전략 고유 비가산 점수",
    } : null,
    ...(rich.score_breakdown?.dimensions || []).map((item) => ({
      label: item.label,
      value: String(item.value),
      basis: `${item.scale_min}–${item.scale_max}`,
      code: item.code,
    })),
  ].filter(Boolean);
  return {
    summary: display(rich.thesis.summary) || "이 회차에는 따로 기록된 선정 요약이 없습니다.",
    catalyst: display(rich.thesis.catalyst),
    drivers,
    risks,
    metrics: [...timingMetrics, ...scoreMetrics],
    timing: rich.timing,
    scoreBreakdown: rich.score_breakdown,
    detailProvenance: recommendation.detail_provenance || null,
    hasRichDetail: true,
  };
}
