import assert from "node:assert/strict";
import test from "node:test";
import { assertDashboardPayload } from "../src/data/contract.js";

function validPayload() {
  return {
    contract_version: "general_screener_v2",
    generated_at: "2026-08-05T02:45:36Z",
    benchmark: "QQQ",
    evidence_status: "HOLD: PRICE_OBSERVATION_ARCHIVE_PENDING",
    runs: [{ strategy: "MLG", run_id: "run-1", report_created_at: "2026-08-05T02:45:36Z" }],
    recommendations: [{
      strategy: "MLG",
      run_id: "run-1",
      symbol: "TEST",
      recommendation_rank: 1,
      score: 88.79,
      screening_price: 211.94,
      current_price: 214.25,
      current_price_as_of: "2026-08-05",
      risk_flags: "event_risk_status=available",
    }],
    performance: { aggregates: [], signals: [] },
  };
}

function validDetail() {
  return {
    contract_version: "recommendation_detail_v1",
    status: "complete",
    thesis: { summary: "검증된 선택 근거", catalyst: "성장률 확인" },
    drivers: [{ code: "quality", label: "QUALITY", value: "84점", format: "text", basis: "deterministic_public_formatter" }],
    risks: [{ code: "primary_risk", label: "EVENT", category: "fundamental", basis: "deterministic_public_formatter" }],
    timing: { rsi14: 55.2, heat: "medium", warning: null, price_as_of: "2026-08-06" },
    score_breakdown: {
      score_name: "production_score",
      total: 88.79,
      aggregation: "strategy_native_non_additive",
      dimensions: [{ code: "quality", label: "QUALITY", value: 0.84, scale_min: 0, scale_max: 1 }],
    },
  };
}

test("accepts the dashboard v2 contract", () => {
  const payload = validPayload();
  assert.equal(assertDashboardPayload(payload), payload);
});

test("a stock briefing binds to the original issuer and run without replacing the official result", () => {
  const payload = validPayload();
  payload.recommendations[0].detail = validDetail();
  const report = {
    schema_version: "general_screener_stock_briefing_v1", strategy: "MLG", run_id: "run-1",
    source_at: payload.runs[0].report_created_at, generated_at: "2026-08-05T02:48:00Z",
    model: "gpt-6-luna", source_sha256: "a".repeat(64), request_hash: "b".repeat(64),
    entries: [{symbol: "TEST", lead: "선정에서 이익의 질이 강점입니다.",
      explanation: "다음 실적에서도 이 강점이 이어지는지 봅니다.", evidence_ids: ["quality"]}],
  };
  assert.equal(assertDashboardPayload({...payload, stock_briefings: [report]}).stock_briefings[0], report);
  for (const change of [
    row => { row.run_id = "another-run"; },
    row => { row.entries[0].symbol = "OTHER"; },
    row => { row.entries[0].evidence_ids = ["growth"]; },
    row => { row.generated_at = "2026-08-01T00:00:00Z"; },
  ]) {
    const corrupt = structuredClone(report);
    change(corrupt);
    const booked = {...payload, stock_briefings: [corrupt]};
    assert.throws(() => assertDashboardPayload(booked), /stock_briefings/);
    assert.deepEqual(assertDashboardPayload(booked, {omitInvalidBriefing: true}), payload);
  }
});

test("TENX stock briefing citations may bind to existing price and cash axes", () => {
  const payload = validPayload();
  payload.runs[0].strategy = "TENX";
  const pick = payload.recommendations[0];
  pick.strategy = "TENX";
  pick.detail = validDetail();
  pick.detail.risks = [];
  Object.assign(pick.detail.score_breakdown, {
    score_name: "tenx_score",
    dimensions: [{code: "value_score", label: "가격 대비 사업기여", value: 0.4, scale_min: 0, scale_max: 1}],
  });
  payload.stock_briefings = [{
    schema_version: "general_screener_stock_briefing_v1", strategy: "TENX", run_id: "run-1",
    source_at: payload.runs[0].report_created_at, generated_at: "2026-08-05T02:48:00Z",
    model: "gpt-6-luna", source_sha256: "a".repeat(64), request_hash: "b".repeat(64),
    entries: [{symbol: "TEST", lead: "이익의 질이 선정에 힘을 보탰습니다.",
      explanation: "앞으로의 실적이 가격을 뒷받침하는지 확인하세요.",
      evidence_ids: ["quality", "value_score"]}],
  }];
  assert.equal(assertDashboardPayload(payload), payload);
  pick.detail.score_breakdown.dimensions = [];
  assert.throws(() => assertDashboardPayload(payload), /unbound citations/);
});

test("accepts native TENX2 and immutable legacy TENX score names without conversion", () => {
  for (const name of ["tenx_score", "tenx_final_score"]) {
    const payload = validPayload();
    payload.runs[0].strategy = "TENX";
    const recommendation = payload.recommendations[0];
    recommendation.strategy = "TENX";
    recommendation.detail = validDetail();
    recommendation.detail.risks = [];
    recommendation.detail.score_breakdown.score_name = name;
    assert.equal(assertDashboardPayload(payload), payload);
    assert.equal(recommendation.detail.score_breakdown.score_name, name);
    assert.equal(recommendation.detail.score_breakdown.total, recommendation.score);
  }
  const mlg = validPayload();
  mlg.recommendations[0].detail = validDetail();
  mlg.recommendations[0].detail.score_breakdown.score_name = "tenx_score";
  assert.throws(() => assertDashboardPayload(mlg), /must be production_score/);
});

test("rejects recommendations that do not reference a run", () => {
  const payload = validPayload();
  payload.recommendations[0].run_id = "missing";
  assert.throws(() => assertDashboardPayload(payload), /existing run/);
});

test("rejects malformed performance aggregates", () => {
  const payload = validPayload();
  payload.performance.aggregates = {};
  assert.throws(() => assertDashboardPayload(payload), /must be an array/);
});

test("rejects object risk flags before encryption", () => {
  const payload = validPayload();
  payload.recommendations[0].risk_flags = { status: "available" };
  assert.throws(() => assertDashboardPayload(payload), /must be a string or null/);
});

test("requires a positive current price and its as-of date together", () => {
  const missingDate = validPayload();
  delete missingDate.recommendations[0].current_price_as_of;
  assert.throws(() => assertDashboardPayload(missingDate), /must be present together/);

  const nonpositive = validPayload();
  nonpositive.recommendations[0].current_price = 0;
  assert.throws(() => assertDashboardPayload(nonpositive), /greater than zero/);
});

test("accepts optional rich recommendation detail", () => {
  const payload = validPayload();
  payload.recommendations[0].detail = validDetail();
  assert.equal(assertDashboardPayload(payload), payload);
});

test("accepts and reconciles publisher price, detail coverage, and build metadata", () => {
  const payload = validPayload();
  payload.recommendations[0].detail = validDetail();
  payload.recommendations[0].screening_price_as_of = "2026-08-04";
  payload.recommendations[0].screening_price_basis = "official_tracking_selection_snapshot";
  payload.recommendations[0].current_price_basis = "validated_price_ledger_current";
  payload.runs[0].detail_coverage = {
    status: "COMPLETE",
    recommendation_count: 1,
    complete_count: 1,
    legacy_unavailable_count: 0,
  };
  payload.archive_detail_coverage = {
    contract_version: "archive_detail_coverage_v1",
    status: "COMPLETE",
    recommendation_count: 1,
    complete_count: 1,
    legacy_unavailable_count: 0,
    by_strategy: [
      { strategy: "MLG", status: "COMPLETE", recommendation_count: 1, complete_count: 1, legacy_unavailable_count: 0 },
      { strategy: "TENX", status: "UNAVAILABLE", recommendation_count: 0, complete_count: 0, legacy_unavailable_count: 0 },
    ],
  };
  payload.price_semantics = {
    contract_version: "general_screener_price_semantics_v1",
    screening_price: {
      meaning: "archived_selection_time_reference_snapshot",
      performance_input: false,
      as_of_field: "screening_price_as_of",
      basis_field: "screening_price_basis",
    },
    current_price: {
      meaning: "latest_valid_completed_eod_close",
      performance_input: false,
      as_of_field: "current_price_as_of",
      basis_field: "current_price_basis",
    },
    official_performance: {
      container: "performance",
      entry_price: "adjusted_open_first_regular_session_after_signal_available",
      measurement_price: "adjusted_close_after_completed_trading_sessions",
      horizon_sessions: [20, 60, 120],
      entry_policy_version: "v2_first_regular_open_after_signal_available",
      benchmark: "QQQ",
    },
    backcast_performance: {
      container: "performance_backcast",
      entry_price: "adjusted_open_first_regular_session_after_archive_commit",
      measurement_price: "adjusted_close_after_completed_trading_sessions",
      horizon_sessions: [20, 60, 120],
      evidence_tier: "RECONSTRUCTED_REPOSITORY_BOUND",
      availability_source: "trusted_repository_archive_commit",
      proof_policy_version: "repository_bound_backcast_v1",
      verified_equivalent_to_official: false,
      benchmark: "QQQ",
    },
  };
  payload.build_metadata = {
    contract_version: "general_screener_build_metadata_v1",
    payload_version: "a".repeat(64),
    deployment_sha: "b".repeat(40),
    cache_bust_token: `${"b".repeat(12)}-${"a".repeat(16)}`,
  };

  assert.equal(assertDashboardPayload(payload), payload);

  const badCoverage = structuredClone(payload);
  badCoverage.runs[0].detail_coverage.complete_count = 0;
  assert.throws(() => assertDashboardPayload(badCoverage), /detail counts|reconcile/);

  const badCacheToken = structuredClone(payload);
  badCacheToken.build_metadata.cache_bust_token = "stale";
  assert.throws(() => assertDashboardPayload(badCacheToken), /cache_bust_token/);
});

test("accepts an explicit structured-reconstruction provenance", () => {
  const payload = validPayload();
  payload.recommendations[0].detail = validDetail();
  payload.recommendations[0].detail_provenance = {
    method: "deterministic_structured_reconstruction",
    source_kind: "compact_audit_snapshot",
    original_telegram_text_used: false,
  };
  assert.equal(assertDashboardPayload(payload), payload);
});

test("rejects reconstruction provenance that claims original Telegram text", () => {
  const payload = validPayload();
  payload.recommendations[0].detail = validDetail();
  payload.recommendations[0].detail_provenance = {
    method: "deterministic_structured_reconstruction",
    source_kind: "compact_audit_snapshot",
    original_telegram_text_used: true,
  };
  assert.throws(() => assertDashboardPayload(payload), /must be false/);
});

test("rejects malformed rich recommendation detail", () => {
  const payload = validPayload();
  payload.recommendations[0].detail = {
    contract_version: "recommendation_detail_v1",
    status: "partial",
  };
  assert.throws(() => assertDashboardPayload(payload), /complete or legacy_unavailable/);
});

function exactPerformanceFixture() {
  const signals = ["TEST", "TESTB"].map((symbol, index) => ({
    strategy: "MLG",
    run_id: "run-1",
    signal_id: index + 101,
    symbol,
    horizon: "20d",
    signal_return: index ? 0.06 : 0.08,
    qqq_return: 0.03,
    excess_return: index ? 0.03 : 0.05,
    entry_session: "2026-07-29",
    measurement_session: "2026-08-05",
    status: "VERIFIED",
  }));
  return {
    status: "PARTIAL",
    reason_code: "LONG_HORIZON_PENDING",
    evaluated_at: "2026-08-06T00:00:00Z",
    evidence_status: "HOLD: PARTIAL_HORIZON_MATRIX",
    portfolio_view: "run_equal_weight",
    horizon_statuses: ["MLG", "TENX"].flatMap((strategy) => ["20d", "60d", "120d"].map((horizon) => ({
      strategy,
      horizon,
      status: strategy === "MLG" && horizon === "20d" ? "VERIFIED" : "PENDING",
      complete_run_count: strategy === "MLG" && horizon === "20d" ? 1 : null,
      underlying_signal_count: strategy === "MLG" && horizon === "20d" ? signals.length : null,
      measurement_session_max: strategy === "MLG" && horizon === "20d" ? "2026-08-05" : null,
      reason_code: strategy === "MLG" && horizon === "20d" ? "COMPLETE_RUNS_AVAILABLE" : "COMPLETE_RUN_PENDING",
    }))),
    aggregates: [{
      strategy: "MLG",
      horizon: "20d",
      equal_weight_return: 0.07,
      qqq_equal_weight_return: 0.03,
      equal_weight_excess_return: 0.04,
      count: 1,
      run_count: 1,
      underlying_signal_count: signals.length,
      portfolio_view: "run_equal_weight",
      qqq_win_rate: 1,
      positive_rate: 1,
      measurement_session_max: "2026-08-05",
      status: "VERIFIED",
    }],
    run_series: [{
      strategy: "MLG",
      run_id: "run-1",
      report_date: "2026-07-29",
      horizon: "20d",
      strategy_return: 0.07,
      qqq_return: 0.03,
      excess_return: 0.04,
      signal_count: signals.length,
      status: "VERIFIED",
    }],
    signals,
  };
}

function backcastFixture() {
  const signals = Array.from({ length: 10 }, (_, index) => ({
    strategy: "MLG",
    run_id: "run-1",
    signal_id: `signal-${index + 1}`,
    symbol: `T${index + 1}`,
    horizon: "20d",
    signal_return: 0.01 + index / 1000,
    qqq_return: 0.008,
    excess_return: 0.002 + index / 1000,
    entry_session: "2026-07-29",
    measurement_session: "2026-08-05",
    status: "RECONSTRUCTED",
  }));
  return {
    status: "PARTIAL",
    reason_code: "RECONSTRUCTED_HORIZON_MATRIX_PARTIAL",
    evaluated_at: "2026-08-06T00:00:00Z",
    evidence_status: "RECONSTRUCTED_REPOSITORY_BOUND",
    evidence_tier: "RECONSTRUCTED_REPOSITORY_BOUND",
    benchmark: "QQQ",
    portfolio_view: "run_equal_weight",
    horizon_statuses: ["MLG", "TENX"].flatMap((strategy) => ["20d", "60d", "120d"].map((horizon) => ({
      strategy,
      horizon,
      status: strategy === "MLG" && horizon === "20d" ? "RECONSTRUCTED" : "PENDING",
      complete_run_count: strategy === "MLG" && horizon === "20d" ? 1 : null,
      underlying_signal_count: strategy === "MLG" && horizon === "20d" ? 10 : null,
      measurement_session_max: strategy === "MLG" && horizon === "20d" ? "2026-08-05" : null,
      reason_code: strategy === "MLG" && horizon === "20d" ? "COMPLETE_RECONSTRUCTED_RUNS" : "COMPLETE_RUN_PENDING",
    }))),
    aggregates: [{
      strategy: "MLG",
      horizon: "20d",
      status: "RECONSTRUCTED",
      equal_weight_return: 0.0145,
      qqq_equal_weight_return: 0.008,
      equal_weight_excess_return: 0.0065,
      count: 1,
      run_count: 1,
      underlying_signal_count: 10,
      portfolio_view: "run_equal_weight",
      qqq_win_rate: 1,
      positive_rate: 1,
      measurement_session_max: "2026-08-05",
    }],
    run_series: [{
      strategy: "MLG",
      run_id: "run-1",
      report_date: "2026-07-28",
      horizon: "20d",
      strategy_return: 0.0145,
      qqq_return: 0.008,
      excess_return: 0.0065,
      signal_count: 10,
      entry_session: "2026-07-29",
      measurement_session: "2026-08-05",
      status: "RECONSTRUCTED",
      provenance: {
        evidence_tier: "RECONSTRUCTED_REPOSITORY_BOUND",
        availability_source: "trusted_repository_archive_commit",
        archive_commit_sha: "a".repeat(40),
        archive_committed_at: "2026-07-28T22:00:00Z",
        source_head_sha: "b".repeat(40),
        source_workflow_path: ".github/workflows/run_mlg_weekly.yml",
        source_workflow_sha256: "c".repeat(64),
        entry_policy_version: "first_regular_open_after_trusted_archive_commit_v1",
        proof_policy_version: "repository_bound_backcast_v1",
        strategy: "MLG",
        run_id: "run-1",
      },
    }],
    signals,
    methodology: {},
  };
}

test("accepts the full exact publisher performance contract", () => {
  const payload = validPayload();
  payload.performance = exactPerformanceFixture();
  payload.evidence_status = payload.performance.evidence_status;
  assert.equal(assertDashboardPayload(payload), payload);
});

test("accepts reconstructed performance only in the separate repository-bound tier", () => {
  const payload = validPayload();
  payload.performance_backcast = backcastFixture();
  assert.equal(assertDashboardPayload(payload), payload);
});

test("rejects reconstructed rows mislabeled as verified or built from partial runs", () => {
  const mislabeled = validPayload();
  mislabeled.performance_backcast = backcastFixture();
  mislabeled.performance_backcast.run_series[0].status = "VERIFIED";
  assert.throws(() => assertDashboardPayload(mislabeled), /must be RECONSTRUCTED/);

  const partial = validPayload();
  partial.performance_backcast = backcastFixture();
  partial.performance_backcast.run_series[0].signal_count = 9;
  assert.throws(() => assertDashboardPayload(partial), /complete MLG run size/);
});

test("rejects reconstructed performance that does not reconcile from signals through aggregates", () => {
  const tamperedAggregate = validPayload();
  tamperedAggregate.performance_backcast = backcastFixture();
  tamperedAggregate.performance_backcast.aggregates[0].equal_weight_return += 0.5;
  assert.throws(() => assertDashboardPayload(tamperedAggregate), /mean reconstructed run return/);

  const missingSeries = validPayload();
  missingSeries.performance_backcast = backcastFixture();
  missingSeries.performance_backcast.aggregates = [];
  missingSeries.performance_backcast.run_series = [];
  missingSeries.performance_backcast.signals = [];
  missingSeries.performance_backcast.horizon_statuses[0].complete_run_count = 0;
  missingSeries.performance_backcast.horizon_statuses[0].underlying_signal_count = 0;
  assert.throws(() => assertDashboardPayload(missingSeries), /at least one complete run and signal/);

  const tamperedSignal = validPayload();
  tamperedSignal.performance_backcast = backcastFixture();
  tamperedSignal.performance_backcast.signals[0].excess_return += 0.01;
  assert.throws(() => assertDashboardPayload(tamperedSignal), /signal_return minus qqq_return/);
});

test("rejects exact performance fields that do not match the publisher contract", () => {
  const missingView = validPayload();
  missingView.performance = exactPerformanceFixture();
  missingView.evidence_status = missingView.performance.evidence_status;
  delete missingView.performance.portfolio_view;
  assert.throws(() => assertDashboardPayload(missingView), /unsupported field|portfolio_view/);

  const missingAggregateView = validPayload();
  missingAggregateView.performance = exactPerformanceFixture();
  missingAggregateView.evidence_status = missingAggregateView.performance.evidence_status;
  delete missingAggregateView.performance.aggregates[0].portfolio_view;
  assert.throws(() => assertDashboardPayload(missingAggregateView), /portfolio_view/);

  const badAggregateCoverage = validPayload();
  badAggregateCoverage.performance = exactPerformanceFixture();
  badAggregateCoverage.evidence_status = badAggregateCoverage.performance.evidence_status;
  badAggregateCoverage.performance.aggregates[0].underlying_signal_count = 3;
  assert.throws(() => assertDashboardPayload(badAggregateCoverage), /must match the VERIFIED horizon coverage/);

  const badEvidence = validPayload();
  badEvidence.performance = exactPerformanceFixture();
  badEvidence.evidence_status = "PASS";
  assert.throws(() => assertDashboardPayload(badEvidence), /must match performance.evidence_status/);
});

test("accepts the exact legacy-unavailable detail shape", () => {
  const payload = validPayload();
  payload.recommendations[0].detail = {
    contract_version: "recommendation_detail_v1",
    status: "legacy_unavailable",
    thesis: { summary: null, catalyst: null },
    drivers: [],
    risks: [],
    timing: { rsi14: null, heat: "unknown", warning: null, price_as_of: null },
    score_breakdown: {
      score_name: "production_score",
      total: null,
      aggregation: "strategy_native_non_additive",
      dimensions: [],
    },
  };
  assert.equal(assertDashboardPayload(payload), payload);
});

test("rejects incomplete exact performance horizon coverage", () => {
  const payload = validPayload();
  payload.performance = {
    status: "HOLD",
    reason_code: "PENDING",
    evaluated_at: null,
    evidence_status: "HOLD: PENDING",
    portfolio_view: "run_equal_weight",
    horizon_statuses: [],
    aggregates: [],
    run_series: [],
    signals: [],
  };
  payload.evidence_status = payload.performance.evidence_status;
  assert.throws(() => assertDashboardPayload(payload), /all 6 strategy and horizon pairs/);
});

test("accepts fail-closed HOLD coverage with nullable observation fields", () => {
  const payload = validPayload();
  payload.performance = {
    status: "HOLD",
    reason_code: "INTEGRITY_GATE_FAILED",
    evaluated_at: null,
    evidence_status: "HOLD: INTEGRITY_GATE_FAILED",
    portfolio_view: "run_equal_weight",
    horizon_statuses: ["MLG", "TENX"].flatMap((strategy) => (
      ["20d", "60d", "120d"].map((horizon) => ({
        strategy,
        horizon,
        status: "HOLD",
        complete_run_count: null,
        underlying_signal_count: null,
        measurement_session_max: null,
        reason_code: "INTEGRITY_GATE_FAILED",
      }))
    )),
    aggregates: [],
    run_series: [],
    signals: [],
  };
  payload.evidence_status = payload.performance.evidence_status;
  assert.equal(assertDashboardPayload(payload), payload);
});

test("run briefing binds current Radar, the cited ticker and the latest official run", () => {
  const payload = validPayload();
  const stamp = payload.runs[0].report_created_at;
  const report = {
    schema_version:"general_screener_run_briefing_v1",status:"generated",reason:"provider_completed",
    model:"gpt-6-luna",request_hash:"a".repeat(64),source_sha256:"b".repeat(64),
    data_as_of:"2026-08-05T03:00:00Z",generated_at:"2026-08-05T03:02:00Z",
    run_identities:[
      {strategy:"MLG",run_id:"run-1",as_of:stamp,valid_until:"2026-08-06T02:45:36Z",
        trading_date:"2026-08-05",origin_kind:"published_screening",quality:"observed"},
      {strategy:"RADAR",run_id:"radar-1",as_of:stamp,valid_until:"2026-08-06T02:00:00Z",
        trading_date:"2026-08-04",origin_kind:"reviewed_market_feed",quality:"observed"},
    ],
    evidence:[
      {id:"e1",strategy:"MLG",symbol:"TEST",text:"게시 검토 근거",published_at:stamp,url:null},
      {id:"e2",strategy:"RADAR",symbol:null,text:"시장 근거",published_at:stamp,url:null},
    ],
    action:{stance:"prioritize",symbol:"TEST",headline:"먼저 검토",rationale:"근거를 확인합니다.",
      watch_trigger:"공식 자료 발표를 확인합니다.",reversal_trigger:"근거 변경 시 다시 검토합니다.",
      evidence_ids:["e1","e2"]},
  };
  payload.run_briefing = report;
  assert.equal(assertDashboardPayload(payload).run_briefing, report);
  assert.equal(assertDashboardPayload({...payload, run_briefing: {...report, model: "gpt-6.2-sol"}})
    .run_briefing.model, "gpt-6.2-sol");
  for (const tamper of [
    r => { r.action.symbol = "OTHER"; },
    r => { r.action.evidence_ids = ["e1"]; },
    r => { r.run_identities[0].run_id = "older"; },
    r => { r.evidence[0].published_at = "2026-08-05T04:00:00Z"; },
    r => { r.evidence[0].url = "https://key:secret@example.org"; },
  ]) {
    const changed = structuredClone(payload);
    tamper(changed.run_briefing);
    assert.throws(() => assertDashboardPayload(changed), /run_briefing/);
    assert.deepEqual(assertDashboardPayload(changed, {omitInvalidBriefing:true}), validPayload());
  }
});
