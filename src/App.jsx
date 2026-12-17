import { RunBriefing } from "./features/qualitative/RunBriefing.jsx";
import { loadRadarNewsDelivery } from "./features/qualitative/news-envelope.js";
import { StockBriefing, RadarNews } from "./features/qualitative/Briefing.jsx";
import { StockOpinion } from "./features/qualitative/StockOpinion.jsx";
import { stockBriefing } from "./features/qualitative/briefing-model.js";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@astryxdesign/core/Button";
import { Badge } from "@astryxdesign/core/Badge";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@astryxdesign/core/SegmentedControl";
import { Tab, TabList } from "@astryxdesign/core/TabList";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Theme } from "@astryxdesign/core/theme";
import { neutralTheme } from "@astryxdesign/theme-neutral/built";
import {
  ArrowLeft,
  BarChart3,
  BookOpen,
  ChevronRight,
  Grid2X2,
  History,
  LockKeyhole,
  LogOut,
  PanelRightOpen,
  Gauge,
  Search,
  TrendingUp,
  X,
} from "lucide-react";
import { decryptEnvelope, EnvelopeDecryptionError, parseEnvelope } from "./crypto/envelope.js";
import { AppErrorBoundary } from "./components/AppErrorBoundary.jsx";
import { strategyDisplayName, screenerDisplayCopy } from "./data/strategy-presentation.js";
import { assertDashboardPayload } from "./data/contract.js";
import { quarantineDashboardPayload } from "./data/payload-quarantine.js";
import { ReturnComparisonChart } from "./features/performance/ReturnComparisonChart.jsx";
import { kstDateKey, UpdateBadge, SectionDisclosure, SectionFooter } from "./components/SectionElements.jsx";
import { modelLabel } from "./features/radar/h25-primary.js";
import { RadarSummary } from "./features/radar/RadarSummary.jsx";
import { RadarView } from "./features/radar/RadarView.jsx";
import { loadSeasonalityDelivery } from "./features/radar/seasonality-envelope.js";
import { loadOptionalRadarDelivery } from "./features/radar/radar-envelope.js";
import {
  getPerformanceState,
  createDashboardIndex,
  getIndexedRecommendation,
  getIndexedStockBriefing,
  getIndexedRunChanges,
  getIndexedRunRecommendations,
  getRecommendationDetail,
  candidateReason,
  isWatchCandidate,
  readableTenxText,
  compactTenxFacts,
  getSymbolTimeline,
  getUnifiedPerformanceCell,
  parseHashRoute,
  resolveSelectedRun,
  searchHistoryRuns,
  getHistorySearchMatches,
  securitySearchTerms,
  searchSecurities,
  serializeHashRoute,
} from "./data/dashboard-model.js";

const STRATEGIES = Object.freeze({
  MLG: { label: "중대형 성장주", pickLabel: "10 PICKS", version: "APEX v1" },
  TENX: { label: "텐베거 유망주", pickLabel: "5 PICKS", version: "TENX" },
});

const HORIZONS = Object.freeze(["20D", "60D", "120D"]);

const RISK_LABELS = Object.freeze({
  "ENTRY TIMING WARNING": "진입 시점",
  "RSI WARNING STATUS": "RSI 경고",
  "EVENT RISK STATUS": "사업 소식",
  "DATA STATUS": "자료 상태",
  NOTE: "참고",
});

const RISK_VALUES = Object.freeze({
  clear: "경고 없음",
  available: "확인 가능",
  unavailable: "기록 없음",
  unknown: "확인되지 않음",
  true: "해당",
  false: "해당 없음",
  fundamental: "사업·재무",
  data_quality: "자료 상태",
  growth: "성장 지속성",
  business: "사업 모델",
  valuation: "주가 부담",
  accounting: "회계",
  cyclicality: "경기 순환",
});

const HEAT_LABELS = Object.freeze({ low: "낮음", medium: "보통", high: "높음" });

const NAV_ITEMS = Object.freeze([
  { id: "overview", label: "OVERVIEW", icon: Grid2X2 },
  { id: "radar", label: "RADAR", icon: Gauge },
  { id: "screener", label: "SCREENER", icon: TrendingUp },
  { id: "history", label: "HISTORY", icon: History },
  { id: "performance", label: "PERFORMANCE", icon: BarChart3 },
]);

const MOBILE_NAV_ITEMS = Object.freeze([
  { id: "overview", label: "OVERVIEW", icon: Grid2X2 },
  { id: "radar", label: "RADAR", icon: Gauge },
  { id: "screener", label: "SCREENER", icon: TrendingUp },
  { id: "history", label: "HISTORY", icon: History },
  { id: "performance", label: "PERF", icon: BarChart3 },
]);

const VIEW_LABELS = Object.freeze({
  radar: "MARKET RADAR",
  overview: "OVERVIEW",
  selection: "SCREENER",
  detail: "SECURITY DETAIL",
  history: "RUN HISTORY",
  performance: "BENCHMARK",
  methodology: "METHOD",
});

const DATE_FORMATTER = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Seoul",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

function formatKst(value) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return `${DATE_FORMATTER.format(date).replace(",", "")} KST`;
}

function formatDate(value) {
  if (!value) return "—";
  return String(value).slice(0, 10);
}

function formatNumber(value, digits = 2) {
  if (value === null || value === undefined || value === "") return "—";
  return Number.isFinite(Number(value)) ? Number(value).toFixed(digits) : "—";
}

function formatCompactNumber(value, digits = 3) {
  if (value === null || value === undefined || value === "") return "—";
  if (!Number.isFinite(Number(value))) return "—";
  return Number(value).toFixed(digits).replace(/\.?0+$/, "");
}

function formatPrice(value) {
  if (value === null || value === undefined || value === "") return "—";
  return Number.isFinite(Number(value))
    ? Number(value).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    : "—";
}

function formatPercent(value) {
  if (value === null || value === undefined || value === "") return "—";
  return `${formatNumber(Number(value) * 100)}%`;
}

function formatPercentPoints(value) {
  if (value === null || value === undefined || value === "") return "—";
  const number = Number(value);
  if (!Number.isFinite(number)) return "—";
  return `${number > 0 ? "+" : ""}${(number * 100).toFixed(2)}%`;
}

function hasValue(value) {
  return value !== null && value !== undefined && value !== "" && value !== "unknown";
}

function formatSigned(value, digits = 2) {
  if (!Number.isFinite(Number(value))) return "—";
  const number = Number(value);
  return `${number > 0 ? "+" : ""}${number.toFixed(digits)}`;
}

function humanizeRiskLabel(value) {
  const normalized = String(value || "NOTE").toUpperCase();
  return RISK_LABELS[normalized] || normalized.replaceAll("_", " ");
}

function humanizeRiskValue(value) {
  const normalized = String(value || "").trim();
  return RISK_VALUES[normalized.toLowerCase()] || normalized;
}

function priceBasisLabel(value) {
  return {
    tracking_archive_snapshot: "선정 시점에 기록한 가격",
    validated_price_ledger_screen: "선정 시점의 검증된 가격",
    validated_price_ledger_current: "최근 거래일의 검증된 종가",
    official_completed_eod_tracking: "거래가 끝난 정규장 종가",
  }[value] || value || null;
}

function benchmarkDisplayName(benchmark) {
  return String(benchmark || "QQQ").toUpperCase() === "QQQ" ? "나스닥100" : benchmark;
}

function benchmarkComparisonCopy(benchmarkLabel, excessReturn) {
  if (!Number.isFinite(Number(excessReturn))) return "비교 가능한 실행을 기다리는 중입니다";
  const value = Number(excessReturn);
  return value >= 0
    ? `${benchmarkLabel} 대비 평균 ${(value * 100).toFixed(2)}% 앞섰습니다`
    : `${benchmarkLabel} 대비 평균 ${(Math.abs(value) * 100).toFixed(2)}% 뒤처졌습니다`;
}

function BenchmarkComparisonCopy({ benchmarkLabel, excessReturn }) {
  if (!Number.isFinite(Number(excessReturn))) return benchmarkComparisonCopy(benchmarkLabel, excessReturn);
  const value = Number(excessReturn);
  const displayValue = `${(Math.abs(value) * 100).toFixed(2)}%`;
  return (
    <>
      <span className="benchmark-copy-prefix">{benchmarkLabel} 대비 평균</span>{" "}
      <span className="benchmark-copy-result">
        <strong className="benchmark-copy-value">{displayValue}</strong>{" "}
        <span className="benchmark-copy-status">{value >= 0 ? "앞섰습니다" : "뒤처졌습니다"}</span>
      </span>
    </>
  );
}

function routeDocumentTitle(route, model) {
  if (route?.view === "detail" && route.symbol) return `${route.symbol} 상세 | GENERAL SCREENER`;
  if (route?.view === "selection") return `${strategyDisplayName(route.strategy || "MLG")} 스크리너 | GENERAL SCREENER`;
  if (route?.view === "performance") return `${strategyDisplayName(route.strategy || "MLG")} 성과 | GENERAL SCREENER`;
  const labels = {
    radar: `시장 신호 (${model})`,
    overview: "개요",
    history: "선정 기록",
    methodology: "방법론",
  };
  return `${labels[route?.view] || "개요"} | GENERAL SCREENER`;
}

function verdictLabel(verdict) {
  const normalized = String(verdict || "").trim().toUpperCase();
  if (normalized === "PASS") return "핵심 후보";
  if (normalized === "RELATIVE_TOP5") return "상위 후보";
  if (normalized === "WATCH" || normalized === "AUDIT") return "관찰 후보";
  if (normalized === "CAUTION") return "주의 후보";
  if (normalized === "FAIL") return "예비 후보";
  return verdict || "—";
}

function verdictClass(verdict) {
  const normalized = String(verdict || "").toUpperCase();
  if (normalized === "RELATIVE_TOP5") return "is-investable";
  if (normalized === "FAIL" || normalized.includes("탈락") || normalized.includes("제외")) return "is-negative";
  if (isWatchCandidate(verdict)) return "is-watch";
  if (normalized.includes("핵심") || normalized === "PASS") return "is-investable";
  return "is-neutral";
}

function returnTone(value) {
  if (!Number.isFinite(Number(value)) || Number(value) === 0) return "is-neutral";
  return Number(value) > 0 ? "is-positive" : "is-negative";
}

function transitionLabel(transition) {
  const status = String(transition?.status || "").toUpperCase();
  if (transition?.isBaseline) return "첫 기록";
  if (status === "NEW") return "새로 선정";
  if (status === "RE-ENTRY") return "다시 선정";
  if (status === "EXIT") return "제외";
  if (transition?.rankingBasisChanged) return "순위 기준 변경";
  if (transition?.scoreBasisChanged) return "점수 계산 방식 변경";
  return formatSigned(transition?.scoreDelta);
}

function transitionTone(transition) {
  const status = String(transition?.status || "").toUpperCase();
  if (transition?.isBaseline) return "is-neutral";
  if (status === "NEW" || status === "RE-ENTRY") return "is-positive";
  if (status === "EXIT") return "is-negative";
  return returnTone(transition?.scoreDelta);
}

function useHashRoute() {
  const [route, setRoute] = useState(() => parseHashRoute(window.location.hash));

  useEffect(() => {
    if (!window.location.hash) {
      window.history.replaceState(null, "", serializeHashRoute(route));
    }
    const handleHashChange = () => {
      const hash = window.location.hash;
      const next = parseHashRoute(hash);
      // Old bookmarks continue to resolve to the same engine, using its public route alias.
      if (/^#\/?(?:(?:selection|screener|detail|performance)\/MLG|methodology\/mlg)(?:\/|$)/i.test(hash)) {
        window.history.replaceState(null, "", serializeHashRoute(next));
      }
      setRoute(next);
    };
    handleHashChange();
    window.addEventListener("hashchange", handleHashChange);
    return () => window.removeEventListener("hashchange", handleHashChange);
  }, []);

  const navigate = useCallback((nextRoute, { replace = false } = {}) => {
    const nextHash = serializeHashRoute(nextRoute);
    if (window.location.hash === nextHash) {
      setRoute(parseHashRoute(nextHash));
      return;
    }
    if (replace) {
      window.history.replaceState(null, "", nextHash);
      setRoute(parseHashRoute(nextHash));
    } else {
      window.location.hash = nextHash.slice(1);
    }
  }, []);

  return [route, navigate];
}

class DashboardPayloadError extends Error {}

function UnlockScreen({ envelope, loadFailed, onRetryLoad, onUnlock }) {
  const [passphrase, setPassphrase] = useState("");
  const [error, setError] = useState("");
  const [isUnlocking, setIsUnlocking] = useState(false);
  const canRetryLoad = loadFailed || error === "payload";

  async function submit(event) {
    event?.preventDefault();
    if (!envelope || !passphrase) return;
    setIsUnlocking(true);
    setError("");
    try {
      await onUnlock(passphrase);
      setPassphrase("");
    } catch (error) {
      setPassphrase("");
      if (error instanceof DashboardPayloadError) setError("payload");
      else if (error instanceof EnvelopeDecryptionError) setError("password");
      else setError("unavailable");
    } finally {
      setIsUnlocking(false);
    }
  }

  return (
    <main className="unlock-screen">
      <header className="unlock-header">
        <span className="brand-wordmark">GENERAL SCREENER</span>
      </header>
      <section className="unlock-panel" aria-labelledby="unlock-title">
        <div className="unlock-symbol" aria-hidden="true"><LockKeyhole size={28} strokeWidth={1.6} /></div>
        <h1 id="unlock-title">GENERAL SCREENER</h1>
        <form onSubmit={submit} className="unlock-form">
          <TextInput
            type="password"
            label="비밀번호"
            value={passphrase}
            onChange={setPassphrase}
            placeholder="********"
            width="100%"
            size="lg"
            hasAutoFocus
            isDisabled={!envelope || canRetryLoad || isUnlocking}
            autoComplete="current-password"
          />
          {error === "password" && <p className="form-error" role="alert">스크리너를 열지 못했습니다. 비밀번호를 다시 입력해 주세요.</p>}
          {error === "unavailable" && <p className="form-error" role="alert">이 브라우저에서 스크리너를 열지 못했습니다. 다른 브라우저에서 다시 시도해 주세요.</p>}
          {canRetryLoad && <p className="form-error" role="alert">{loadFailed
            ? "스크리너를 불러오지 못했습니다."
            : "스크리너를 열지 못했습니다. 잠시 후 다시 시도해 주세요."}</p>}
          {canRetryLoad ? <Button type="button" label="다시 불러오기" variant="primary" size="lg" width="100%"
            onClick={() => { setError(""); onRetryLoad(); }} /> : <Button
            type="submit"
            label={envelope ? "스크리너 열기" : "스크리너를 불러오는 중"}
            variant="primary"
            size="lg"
            width="100%"
            isDisabled={!envelope || !passphrase}
            isLoading={isUnlocking}
          />}
        </form>
      </section>
    </main>
  );
}

function StrategyModeControl({ strategy, onChange, label = "스크리닝 전략", includeAll = false }) {
  return (
    <SegmentedControl value={strategy} onChange={onChange} label={label} size="md" layout="fill">
      {includeAll&&<SegmentedControlItem value="ALL" label="전체" />}
      <SegmentedControlItem value="MLG" label={includeAll?"APEX":"APEX 중대형 성장주"} />
      <SegmentedControlItem value="TENX" label={includeAll?"TENX":"TENX 텐베거 유망주"} />
    </SegmentedControl>
  );
}

function BrandHeader({
  activeView,
  strategy,
  query,
  setQuery,
  searchResults,
  onOpenSearchResult,
  onLock,
}) {
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const searchTriggerRef = useRef(null);
  const searchWrapRef = useRef(null);
  const hasSearchQuery = Boolean(query.trim());
  const searchResultsId = "global-security-search-results";
  const searchPanelId = "global-security-search-panel";

  useEffect(() => {
    if (!mobileSearchOpen) return;
    requestAnimationFrame(() => searchWrapRef.current?.querySelector("input")?.focus());
  }, [mobileSearchOpen]);

  useEffect(() => {
    setMobileSearchOpen(false);
  }, [activeView]);

  function closeMobileSearch() {
    setMobileSearchOpen(false);
    requestAnimationFrame(() => searchTriggerRef.current?.focus());
  }

  function openSearchResult(result) {
    setQuery("");
    setMobileSearchOpen(false);
    onOpenSearchResult(result);
  }

  return (
    <header className="topbar">
      <div className="brand-wordmark">GENERAL SCREENER</div>
      <div className="topbar-context">
        <span>{VIEW_LABELS[activeView] || "GENERAL"}</span>
        {["selection", "detail", "performance"].includes(activeView) ? <strong>{strategyDisplayName(strategy)}</strong> : null}
      </div>
      <div
        className={`top-search ${mobileSearchOpen ? "is-open" : ""}`}
        id={searchPanelId}
        role="search"
        aria-label="전체 선정 기록 검색"
        ref={searchWrapRef}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            setQuery("");
            if (mobileSearchOpen) closeMobileSearch();
          }
        }}
      >
        <TextInput
          label="전체 선정 기록 검색"
          isLabelHidden
          value={query}
          onChange={setQuery}
          onKeyDown={(event) => {
            if (event.key !== "ArrowDown" || !searchResults.length) return;
            event.preventDefault();
            searchWrapRef.current?.querySelector(".global-search-results button")?.focus();
          }}
          placeholder="전체 기록에서 티커 또는 회사명"
          startIcon={<Search size={16} strokeWidth={1.8} />}
          hasClear
          width="100%"
          size="lg"
          aria-controls={hasSearchQuery ? searchResultsId : undefined}
        />
        <button type="button" className="mobile-search-close" aria-label="검색 닫기" onClick={closeMobileSearch}>
          <X size={20} />
        </button>
        {hasSearchQuery ? (
          <div className="global-search-results" id={searchResultsId} aria-live="polite" aria-label="전체 선정 기록 검색 결과">
            {searchResults.length ? searchResults.map((result) => (
              <button
                type="button"
                key={`${result.strategy}:${result.runId}:${result.symbol}`}
                onClick={() => openSearchResult(result)}
              >
                <span className="global-search-symbol">{result.symbol}</span>
                <span className="global-search-company">{result.companyName || "회사명 기록 없음"}</span>
                <span className="global-search-context">{strategyDisplayName(result.strategy)} · {result.reportDate} · {formatNumber(result.score)}점</span>
                <ChevronRight size={16} aria-hidden="true" />
              </button>
            )) : <p>일치하는 종목이 없습니다. 검색어를 바꿔 보세요.</p>}
          </div>
        ) : null}
      </div>
      <button
        type="button"
        className="mobile-search-trigger"
        ref={searchTriggerRef}
        aria-label="전체 선정 기록 검색 열기"
        aria-expanded={mobileSearchOpen}
        aria-controls={searchPanelId}
        onClick={() => setMobileSearchOpen(true)}
      >
        <Search size={18} strokeWidth={1.8} />
      </button>
      <button type="button" className="mobile-lock" onClick={onLock} aria-label="스크리너 잠금">
        <LockKeyhole size={18} />
      </button>
    </header>
  );
}

function SideNav({ activeView, onNavigate, onLock }) {
  return (
    <aside className="side-nav" aria-label="주요 메뉴">
      <div className="side-nav-items">
        {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
          const active = id === "screener"
            ? ["selection", "detail"].includes(activeView)
            : id === activeView;
          return (
            <button
              type="button"
              key={id}
              className={`side-nav-item ${active ? "is-active" : ""}`}
              aria-current={active ? "page" : undefined}
              onClick={() => onNavigate(id)}
              title={label}
            >
              <Icon size={21} strokeWidth={1.7} aria-hidden="true" />
              <span>{label}</span>
            </button>
          );
        })}
      </div>
      <div className="side-nav-utility">
        <button type="button" title="스크리너 잠금" aria-label="스크리너 잠금" onClick={onLock}><LogOut size={20} /></button>
      </div>
    </aside>
  );
}

function MobileNav({ activeView, onNavigate }) {
  return (
    <nav className="mobile-nav" aria-label="모바일 주요 메뉴">
      {MOBILE_NAV_ITEMS.map(({ id, label, icon: Icon }) => {
        const active = id === "screener" ? ["selection", "detail"].includes(activeView) : id === activeView;
        return (
          <button
            type="button"
            key={id}
            className={active ? "is-active" : ""}
            aria-current={active ? "page" : undefined}
            aria-label={id === "performance" ? "PERF · 수익률 비교" : undefined}
            onClick={() => onNavigate(id)}
          >
            <Icon size={22} strokeWidth={1.7} aria-hidden="true" />
            <span>{label}</span>
          </button>
        );
      })}
    </nav>
  );
}

function RecommendationTable({ recommendations, hasQuery, selectedSymbol, transitions, onPreview, onOpenDetail }) {
  return (
    <div className="recommendation-table-wrap">
      <table className="recommendation-table">
        <thead>
          <tr>
            <th scope="col">순위</th>
            <th scope="col">종목</th>
            <th scope="col" className="company-column">회사</th>
            <th scope="col">후보 유형</th>
            <th scope="col" className="number-cell">점수</th>
            <th scope="col" className="number-cell">선정 당시 가격</th>
            <th scope="col" className="number-cell delta-column">점수 변화</th>
            <th scope="col"><span className="sr-only">상세</span></th>
          </tr>
        </thead>
        <tbody>
          {recommendations.map((item) => {
            const transition = transitions?.get(item.symbol);
            return (
            <tr key={`${item.run_id}:${item.signal_id || item.symbol}`} className={item.symbol === selectedSymbol ? "is-selected" : ""}>
              <td>{String(item.recommendation_rank).padStart(2, "0")}</td>
              <td className="ticker-cell">
                <button
                  type="button"
                  className="row-select-button"
                  aria-pressed={item.symbol === selectedSymbol}
                  aria-label={`${item.symbol}, ${item.company_name || "회사명 기록 없음"}, ${item.recommendation_rank}위, ${verdictLabel(item.verdict)}, 미리보기`}
                  onClick={() => onPreview(item.symbol)}
                >
                  {item.symbol}
                </button>
              </td>
              <td className="company-column">{item.company_name || "—"}</td>
              <td className={`verdict-cell ${verdictClass(item.verdict)}`}>{verdictLabel(item.verdict)}</td>
              <td className="number-cell score-cell">{formatNumber(item.score)}</td>
              <td className="number-cell muted-number">{formatPrice(item.screening_price)}</td>
              <td className={`number-cell delta-column ${transitionTone(transition)}`}>
                {transitionLabel(transition)}
              </td>
              <td className="row-action-cell">
                <button type="button" onClick={() => onOpenDetail(item.symbol)} aria-label={`${item.symbol}, ${item.company_name || "회사명 기록 없음"}, ${item.recommendation_rank}위, ${verdictLabel(item.verdict)}, 상세 보기`}>
                  <ChevronRight size={17} aria-hidden="true" />
                </button>
              </td>
            </tr>
          );})}
        </tbody>
      </table>
      <ol className="recommendation-mobile-list" aria-label="선정 종목">
        {recommendations.map((item) => {
          const transition = transitions?.get(item.symbol);
          return (
          <li key={`mobile:${item.run_id}:${item.signal_id || item.symbol}`}>
            <button
              type="button"
              className={item.symbol === selectedSymbol ? "is-selected" : ""}
              aria-current={item.symbol === selectedSymbol ? "true" : undefined}
              aria-label={`${item.symbol}, ${item.company_name || "회사명 기록 없음"}, ${item.recommendation_rank}위, ${verdictLabel(item.verdict)}, 상세 보기`}
              onClick={() => onOpenDetail(item.symbol)}
            >
              <span className="mobile-rank">{String(item.recommendation_rank).padStart(2, "0")}</span>
              <span className="mobile-security">
                <strong>{item.symbol}</strong>
                <small>{item.company_name || "회사명 기록 없음"}</small>
                <span className={verdictClass(item.verdict)}>{verdictLabel(item.verdict)}</span>
              </span>
              <span className="mobile-numbers">
                <strong><small>점수</small>{formatNumber(item.score)}</strong>
                <span className={transitionTone(transition)}><small>점수 변화</small>{transitionLabel(transition)}</span>
              </span>
              <ChevronRight size={22} strokeWidth={1.7} aria-hidden="true" />
            </button>
          </li>
        );})}
      </ol>
      {recommendations.length === 0 ? (
        <div className="empty-list">{hasQuery
          ? "일치하는 종목이 없습니다. 검색어를 바꿔 보세요."
          : "이 회차에는 선정 종목이 없습니다."}</div>
      ) : null}
    </div>
  );
}

function FactTape({ items, className = "" }) {
  const visible = items.filter((item) => hasValue(item.value));
  if (!visible.length) return null;
  return (
    <dl className={`fact-tape ${className}`}>
      {visible.map((item) => (
        <div key={`${item.label}:${item.value}`}>
          <dt>{screenerDisplayCopy(item.label)}</dt>
          <dd className={item.tone ? `is-${item.tone}` : ""} title={String(screenerDisplayCopy(item.value))}>{screenerDisplayCopy(item.value)}</dd>
        </div>
      ))}
    </dl>
  );
}

function EvidenceList({ items, limit = null }) {
  const visible = (limit ? items.slice(0, limit) : items).filter((item) => hasValue(item.value));
  if (!visible.length) return null;
  return (
    <ul className="evidence-list">
      {visible.map((item, index) => (
        <li key={`${item.label}:${item.value}:${index}`}>
          <strong>{screenerDisplayCopy(item.label)}</strong>
          <span>{screenerDisplayCopy(item.value)}</span>
        </li>
      ))}
    </ul>
  );
}

function RiskList({ risks, limit = null }) {
  const visible = (limit ? risks.slice(0, limit) : risks).filter((item) => hasValue(item.value));
  if (!visible.length) return null;
  return (
    <ul className="risk-list">
      {visible.map((item, index) => (
        <li key={`${item.label}:${item.value}:${index}`}>
          <strong>{screenerDisplayCopy(humanizeRiskLabel(item.label))}</strong>
          <span>{screenerDisplayCopy(humanizeRiskValue(item.value))}</span>
        </li>
      ))}
    </ul>
  );
}

function SymbolTimelineTable({ timeline, limit = 10 }) {
  const entries = (timeline?.entries || []).slice(0, limit);
  if (!entries.length) return null;
  return (
    <div className="symbol-timeline-wrap">
      <table className="symbol-timeline-table">
        <thead>
          <tr>
            <th scope="col">선정일</th><th scope="col">변화</th><th scope="col">선정 제외 회차</th>
            <th scope="col">순위</th><th scope="col">점수</th><th scope="col">점수 변화</th><th scope="col">연속 선정</th>
          </tr>
        </thead>
        <tbody>
          {entries.map((entry) => (
            <tr key={`${entry.runId}:${entry.status}`}>
              <td>{formatDate(entry.reportDate || entry.reportCreatedAt)}</td>
              <td className={`timeline-state is-${entry.status.toLowerCase()}`}>{entry.isBaseline ? "첫 선정" : { NEW: "새로 선정", "RE-ENTRY": "다시 선정", RETAINED: "유지", EXIT: "제외" }[entry.status] || entry.status}</td>
              <td>{entry.missingRunCount ? `${entry.missingRunCount}회` : "—"}</td>
              <td>{entry.currentRank ?? "—"}</td>
              <td>{formatNumber(entry.currentScore)}</td>
              <td>{entry.rankingBasisChanged ? "순위 기준 변경" : entry.scoreBasisChanged ? "점수 계산 방식 변경" : entry.status === "NEW" ? "—" : formatSigned(entry.scoreDelta)}</td>
              <td>{entry.status === "EXIT" ? "종료" : `${entry.streak}회`}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function DetailPanel({ recommendation, strategy, run, timeline, opinion, isHistorical = false, onClose, onOpenFull, compact = false, full = false }) {
  if (!recommendation) {
    return <aside className="detail-panel empty-detail">종목을 고르면 선정 이유를 볼 수 있습니다.</aside>;
  }
  const detail = getRecommendationDetail(recommendation);
  const watchReason = candidateReason(recommendation, detail);
  const watchLabel = verdictLabel(recommendation.verdict) === "주의 후보" ? "주의 이유" : "관찰 이유";
  const watchNote = watchReason && (
    <p className="candidate-reason"><strong>{watchLabel}</strong> {watchReason}</p>
  );
  const briefing = stockBriefing(recommendation);
  const nativeTenx = recommendation.strategy === "TENX" && detail.scoreBreakdown?.score_name === "tenx_score";
  const visibleDrivers = nativeTenx
    ? detail.drivers.map((item) => ({ ...item, basis: null, value: readableTenxText(item.value) }))
    : detail.drivers;
  const tenxFacts = nativeTenx ? compactTenxFacts(detail) : null;
  const dataCautions = tenxFacts?.points.filter((item) => item.label === "자료 상태") || [];
  const hasCurrentPrice = hasValue(recommendation.current_price);
  const displayCurrentPrice = hasCurrentPrice ? formatPrice(recommendation.current_price) : "종가 기록 없음";
  const latestTimeline = timeline?.entries?.find((entry) => entry.recommendation) || null;
  const timingFacts = [
    { label: "단기 과열", value: HEAT_LABELS[detail.timing?.heat] || detail.timing?.heat, tone: detail.timing?.heat === "high" ? "amber" : null },
    { label: "RSI (14일)", value: hasValue(detail.timing?.rsi14) ? formatNumber(detail.timing.rsi14, 1) : null },
    { label: "진입 시 유의", value: detail.timing?.warning, tone: detail.timing?.warning ? "amber" : null },
    { label: "지표 기준일", value: detail.timing?.price_as_of },
  ];
  const factItems = [
    ...timingFacts,
    { label: "큰 산업 분류", value: recommendation.sector },
    { label: "세부 업종", value: recommendation.industry },
    { label: "선정 횟수", value: timeline?.selectedRunCount ? `${timeline.selectedRunCount}회` : null },
    { label: "직전 순위", value: latestTimeline?.previousRank },
  ];
  const knownFacts = [
    { label: "공식 순위", value: String(recommendation.recommendation_rank).padStart(2, "0") },
    { label: "전략 점수", value: formatNumber(recommendation.score) },
    { label: "최근 종가", value: displayCurrentPrice },
    { label: "선정 당시 가격", value: formatPrice(recommendation.screening_price) },
    { label: "후보 유형", value: verdictLabel(recommendation.verdict) },
  ];
  const primaryEvidence = nativeTenx ? tenxFacts.growth : visibleDrivers.length ? visibleDrivers : knownFacts;
  const scoreEvidence = nativeTenx ? tenxFacts.points : (detail.scoreBreakdown?.dimensions || []).map((item) => ({
    label: item.label,
    value: `${formatCompactNumber(item.value)}${hasValue(item.scale_max) ? ` / ${formatCompactNumber(item.scale_max)}` : ""}`,
  }));

  if (full) {
    return (
      <article className={`detail-dossier dossier-v2${nativeTenx ? " is-tenx" : ""}`} aria-label={`${recommendation.symbol} 전체 상세`}>
        <header className="dossier-hero">
          <div>
            <h1>{recommendation.symbol}</h1>
            {recommendation.company_name ? <span>{recommendation.company_name}</span> : null}
          </div>
          <dl>
            <div className="dossier-headline-metric"><dt>전략 점수</dt><dd>{formatNumber(recommendation.score)}</dd></div>
            <div className="dossier-headline-metric"><dt>순위</dt><dd>{String(recommendation.recommendation_rank).padStart(2, "0")}</dd></div>
            <div><dt>후보 유형</dt><dd className={verdictClass(recommendation.verdict)}>{verdictLabel(recommendation.verdict)}</dd></div>
            <div><dt>최근 종가</dt><dd>{displayCurrentPrice}{hasCurrentPrice ? <small className="metric-as-of">{recommendation.current_price_as_of} 기준</small> : null}</dd></div>
          </dl>
        </header>
        {(!isHistorical || opinion) && <StockOpinion symbol={recommendation.symbol} opinion={opinion} />}
        {watchNote}
        <SectionDisclosure className="dossier-evidence" title="선정 이유와 유의점">
          <div className="dossier-grid">
            <section className="dossier-block">
              <h2>선정 이유</h2>
              <EvidenceList items={primaryEvidence} />
              {detail.catalyst ? <p className="detail-catalyst">{nativeTenx ? "두 전망연도의 성장률은 같은 기준연도 대비 애널리스트 예상치입니다." : screenerDisplayCopy(detail.catalyst)}</p> : null}
            </section>

            <section className="dossier-block">
              <h2>유의할 점</h2>
              {detail.risks.length ? <RiskList risks={detail.risks} /> : !dataCautions.length ? <p>이 회차에는 따로 기록된 유의점이 없습니다.</p> : null}
              <EvidenceList items={dataCautions} />
              {!nativeTenx && detail.hasRichDetail && detail.summary ? <p className="selection-caution-note">{screenerDisplayCopy(detail.summary.replace(/^최종 기준 통과;\s*단,\s*/, "유의 항목: ").replace(/경기민감도$/, "경기 변동에 따른 실적 변화"))}</p> : null}
              <FactTape items={timingFacts} />
            </section>
          </div>
          <StockBriefing recommendation={recommendation} value={briefing} />
        </SectionDisclosure>
        <div className="dossier-grid">
          <section className="dossier-block is-wide">
            <h2>종목 이력 <span className="section-inline-note">{timeline?.selectedRunCount || 0}회 선정 · 최장 {timeline?.maxStreak || 0}회 연속</span></h2>
            <SymbolTimelineTable timeline={timeline} />
          </section>
        </div>

        <section className="dossier-facts" aria-labelledby="dossier-facts-title">
          <h2 id="dossier-facts-title">종목 정보</h2>
          <FactTape items={factItems.slice(timingFacts.length)} />
        </section>

        <details className="provenance-details">
          <summary><span>점수 구성과 자료 출처</span><ChevronRight size={16} aria-hidden="true" /></summary>
          {scoreEvidence.length ? <div className="provenance-score"><h3>점수 구성</h3><EvidenceList items={scoreEvidence} /></div> : null}
          {nativeTenx ? <div className="provenance-score"><h3>점수 계산에 쓴 자료</h3><EvidenceList items={visibleDrivers} /></div> : null}
          <p>{detail.hasRichDetail
            ? "선정 당시 저장된 수치로 구성했습니다."
            : "이전 기록에는 당시 순위·점수·가격·유의점이 남아 있습니다."}</p>
          <dl>
            <div><dt>실행 ID</dt><dd>{run?.run_id || recommendation.run_id || "—"}</dd></div>
            <div><dt>신호 ID</dt><dd>{recommendation.signal_id || "—"}</dd></div>
            <div><dt>보고 시각</dt><dd>{formatKst(run?.report_created_at)}</dd></div>
            <div><dt>소스 SHA</dt><dd>{run?.sha || run?.commit_sha || recommendation.source_sha || "—"}</dd></div>
            <div><dt>선정 가격 기준</dt><dd>{priceBasisLabel(recommendation.screening_price_basis) || (hasValue(recommendation.screening_price) ? "선정 당시 기록" : "기록 없음")}{recommendation.screening_price_as_of ? ` · ${recommendation.screening_price_as_of}` : ""}</dd></div>
            <div><dt>최근 종가 기준</dt><dd>{priceBasisLabel(recommendation.current_price_basis) || "—"}{recommendation.current_price_as_of ? ` · ${recommendation.current_price_as_of}` : ""}</dd></div>
          </dl>
        </details>
      </article>
    );
  }

  return (
    <aside className={`detail-panel security-preview ${compact ? "is-compact" : ""}`} aria-label={`${recommendation.symbol} 미리보기`}>
      {onClose ? (
        <button type="button" className="detail-close" onClick={onClose} aria-label="종목 상세 닫기" autoFocus><X size={20} /></button>
      ) : null}
      <div className="detail-heading">
        <h2>{recommendation.symbol}</h2>
        <p>{recommendation.company_name || "회사명 기록 없음"}</p>
      </div>
      <dl className="detail-metrics">
        <div><dt>전략 점수</dt><dd className="preview-number">{formatNumber(recommendation.score)}</dd></div>
        <div><dt>후보 유형</dt><dd className={verdictClass(recommendation.verdict)}>{verdictLabel(recommendation.verdict)}</dd></div>
        <div><dt>최근 종가</dt><dd className="preview-number">{displayCurrentPrice}{hasCurrentPrice ? <small className="metric-as-of">{recommendation.current_price_as_of} 기준</small> : null}</dd></div>
        {recommendation.sector ? <div><dt>큰 산업 분류</dt><dd>{recommendation.sector}</dd></div> : null}
      </dl>
      {(!isHistorical || opinion) && <StockOpinion symbol={recommendation.symbol} opinion={opinion} compact />}
      {watchNote}
      <section className="detail-summary">
        <h3>선정 이유</h3>
        <EvidenceList items={primaryEvidence} limit={2} />
      </section>
      <FactTape items={timingFacts} />
      {!detail.hasRichDetail ? <div className="archive-notice"><strong>과거 기록</strong><p>이전 기록에는 당시 순위·점수·가격·유의점이 남아 있습니다.</p></div> : null}
      <RiskList risks={detail.risks} limit={3} />
      {dataCautions.length ? <div className="detail-data-caution"><EvidenceList items={dataCautions} /></div> : null}
      {onOpenFull ? (
        <button type="button" className="detail-open-full" onClick={onOpenFull}>
          종목 상세 보기 <ChevronRight size={17} aria-hidden="true" />
        </button>
      ) : null}
    </aside>
  );
}

export function PerformancePanel({ strategy, performance, backcast, evidenceStatus, range, setRange, benchmark = "QQQ" }) {
  const benchmarkLabel = benchmarkDisplayName(benchmark);
  const officialEvidence = getPerformanceState(performance, evidenceStatus);
  const cell = getUnifiedPerformanceCell(performance, backcast, strategy, range);
  const { aggregate, runSeries, signals, source } = cell;
  const selectedStatus = cell.horizonStatus;
  const isHeld = selectedStatus?.status === "HOLD";
  const hasMissingPrices = ["PRICE_OBSERVATION_ARCHIVE_INCOMPLETE", "PARTIAL_RUN_OBSERVATIONS"]
    .includes(selectedStatus?.reason_code);
  const expectedSignals = strategy === "MLG" ? 10 : 5;
  const completeRuns = Number(selectedStatus?.complete_run_count ?? aggregate?.run_count ?? runSeries.length ?? 0);
  const strategyReturn = Number(aggregate?.equal_weight_return);
  const benchmarkReturn = Number(aggregate?.qqq_equal_weight_return);
  const excessReturn = Number(aggregate?.equal_weight_excess_return);
  const benchmarkWinCount = runSeries.filter((item) => Number(item.excess_return) > 0).length;
  const sourceLabel = source === "MIXED"
    ? "전체 측정 기록"
    : source === "VERIFIED"
      ? "공식 측정"
      : source === "RECONSTRUCTED"
        ? "과거 가격으로 계산"
        : isHeld ? "수익률 표시 불가" : "측정 대기";
  const sourceVariant = source === "VERIFIED" ? "green" : ["MIXED", "RECONSTRUCTED"].includes(source) ? "cyan" : "neutral";
  const entryBasisLabel = source === "MIXED"
    ? "각 선정 결과를 공개하거나 기록을 확정한 뒤 처음 열린 정규장 시가"
    : source === "VERIFIED"
      ? "선정 결과를 공개한 뒤 처음 열린 정규장 시가"
      : "기록을 확정한 뒤 처음 열린 정규장 시가";
  return (
    <section className="performance-panel performance-panel-v2" aria-labelledby="performance-title">
      <header className="performance-panel-header">
        <div>
          <h2 id="performance-title">{strategyDisplayName(strategy)} vs {benchmarkLabel}</h2>
        </div>
        {!aggregate ? <Badge variant={sourceVariant} label={sourceLabel} /> : null}
      <div className="performance-controls">
        <div>
          <SegmentedControl value={range} onChange={setRange} label="추천 후 측정 기간" size="md" layout="fill">
            {HORIZONS.map((item) => <SegmentedControlItem key={item} value={item} label={item.replace("D", "거래일")} />)}
          </SegmentedControl>
        </div>
      </div>
      </header>

      <div id={`performance-panel-${strategy}`} role="region" aria-live="polite">
        {aggregate ? (
          <>
            <section className="performance-result" aria-label={`${strategyDisplayName(strategy)} ${range.replace("D", "거래일")} 수익률 비교`}>
              <div className="performance-result-copy">
                <p><strong>{strategyDisplayName(strategy)} <span className={returnTone(strategyReturn)}>{formatPercent(strategyReturn)}</span></strong><span>vs</span><strong>{benchmarkLabel} <span className={returnTone(benchmarkReturn)}>{formatPercent(benchmarkReturn)}</span></strong></p>
                <h3 className={returnTone(excessReturn)}><BenchmarkComparisonCopy benchmarkLabel={benchmarkLabel} excessReturn={excessReturn} /></h3>
              </div>
              <dl className="performance-kpis">
                <div><dt>평균 수익률</dt><dd className={returnTone(strategyReturn)}>{formatPercent(strategyReturn)}</dd></div>
                <div><dt>{benchmarkLabel} 대비</dt><dd className={returnTone(excessReturn)}>{formatPercentPoints(excessReturn)}</dd></div>
                <div><dt>측정 완료</dt><dd>{completeRuns}회</dd></div>
                <div><dt>{benchmarkLabel}보다 높았던 회차</dt><dd>{benchmarkWinCount} / {completeRuns}회</dd></div>
              </dl>
            </section>

            <ReturnComparisonChart points={runSeries} strategy={strategy} benchmark={benchmarkLabel} horizon={range} />

            <div className="performance-table-wrap">
              <table className="performance-run-table">
                <thead><tr><th>추천일</th><th>{strategyDisplayName(strategy)}</th><th>{benchmarkLabel}</th><th>{benchmarkLabel} 대비</th><th>계산에 포함한 종목</th></tr></thead>
                <tbody>
                  {runSeries.map((item) => (
                    <tr key={`${item.run_id}:${item.report_date}`}>
                      <td data-label="추천일"><span>{item.report_date}</span></td>
                      <td data-label={strategyDisplayName(strategy)}>{formatPercent(item.strategy_return)}</td>
                      <td data-label={benchmarkLabel}>{formatPercent(item.qqq_return)}</td>
                      <td data-label={`${benchmarkLabel} 대비`} className={returnTone(item.excess_return)}>{formatPercentPoints(item.excess_return)}</td>
                      <td data-label="계산에 포함한 종목">{item.signal_count} / {expectedSignals}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <details className="signals-details">
              <summary>종목별 측정 기록 {signals.length}건 <ChevronRight size={16} aria-hidden="true" /></summary>
              {signals.length ? (
                <div className="signals-table-wrap">
                  <table>
                    <thead><tr><th>종목</th><th>진입일</th><th>측정일</th><th>수익률</th><th>{benchmarkLabel} 대비</th></tr></thead>
                    <tbody>{signals.map((item) => (
                      <tr key={`${item.run_id}:${item.signal_id}:${item.horizon}`}>
                        <th scope="row" data-label="종목">{item.symbol}</th><td data-label="진입일">{item.entry_session}</td><td data-label="측정일">{item.measurement_session}</td>
                        <td data-label="수익률">{formatPercent(item.signal_return)}</td><td data-label={`${benchmarkLabel} 대비`}>{formatPercentPoints(item.excess_return)}</td>
                      </tr>
                    ))}</tbody>
                  </table>
                </div>
              ) : null}
            </details>

            <details className="calculation-details">
              <summary>수익률 계산 방법<ChevronRight size={16} aria-hidden="true"/></summary>
              <div>
                <p>같은 종목이 여러 회차에 포함되거나 측정 기간이 겹칠 수 있습니다.</p>
                <p>{entryBasisLabel}부터 수익률을 계산합니다. {benchmarkLabel}에도 같은 거래일을 적용합니다. 종목 {expectedSignals}개의 가격이 모두 있는 회차만 같은 비중으로 평균합니다. 수수료와 주문 가격 차이는 계산에서 뺍니다.</p>
                <dl>
                  <div><dt>현재 표시</dt><dd>{sourceLabel}</dd></div>
                  <div><dt>공식 측정 기록</dt><dd>{officialEvidence.level}</dd></div>
                  <div><dt>최신 측정일</dt><dd>{aggregate.measurement_session_max || "—"}</dd></div>
                  <div><dt>검증 기록</dt><dd>{source === "MIXED" ? "VERIFIED + REPOSITORY-BOUND" : source === "RECONSTRUCTED" ? "REPOSITORY-BOUND" : officialEvidence.reason}</dd></div>
                </dl>
              </div>
            </details>
          </>
        ) : (
          <div className="performance-empty">
            <strong>{strategyDisplayName(strategy)} {range.replace("D", "거래일")} {isHeld ? "수익률을 표시할 수 없습니다" : "측정을 마친 추천이 아직 없습니다"}</strong>
            <p>{hasMissingPrices
              ? "일부 가격이 없어 수익률을 계산할 수 없습니다."
              : isHeld
                ? "측정에 필요한 거래일이나 가격을 확인하지 못했습니다."
                : `추천 후 ${range.replace("D", "거래일")}이 지나고, 종목 ${expectedSignals}개와 ${benchmarkLabel}의 가격이 모이면 표시합니다.`}</p>
            {strategy === "TENX" ? <p>TENX2 선정 기록부터 성과를 계산합니다.</p> : null}
            {selectedStatus?.reason_code ? <details className="performance-empty-details"><summary>측정 기록<ChevronRight size={16} aria-hidden="true"/></summary><small>{selectedStatus.reason_code}</small></details> : null}
          </div>
        )}
      </div>
    </section>
  );
}

function SelectionView({ payload, index, strategy, query, setQuery, selectedRunId, selectedSymbol, onSelectSymbol, onOpenDetail, onLatest, onStrategy }) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const tabletDetailTriggerRef = useRef(null);
  const tabletDrawerRef = useRef(null);
  const { latestRun, currentRun, requestedRunMissing } = useMemo(
    () => resolveSelectedRun(payload.runs, strategy, selectedRunId),
    [payload.runs, selectedRunId, strategy],
  );
  const allRecommendations = useMemo(
    () => currentRun ? getIndexedRunRecommendations(index, strategy, currentRun.run_id) : [],
    [currentRun, index, strategy],
  );
  const recommendations = useMemo(() => {
    const terms = securitySearchTerms(query);
    if (!terms.length) return allRecommendations;
    return allRecommendations.filter((item) => (
      terms.every((term) => `${item.symbol} ${item.company_name || ""}`.toUpperCase().includes(term))
    ));
  }, [allRecommendations, query]);
  const resolvedSelected = recommendations.find((item) => item.symbol === selectedSymbol)
    || recommendations[0]
    || null;
  const runChanges = getIndexedRunChanges(index, strategy, currentRun?.run_id);
  const transitions = new Map(
    (runChanges?.transitions || [])
      .filter((item) => item.recommendation)
      .map((item) => [item.symbol, item]),
  );
  const selectedTimeline = resolvedSelected ? getSymbolTimeline(index, strategy, resolvedSelected.symbol) : null;
  const selectedOpinion = resolvedSelected ? getIndexedStockBriefing(index, strategy, currentRun.run_id, resolvedSelected.symbol) : null;
  const isHistorical = Boolean(currentRun && latestRun && String(currentRun.run_id) !== String(latestRun.run_id));

  useEffect(() => {
    setDrawerOpen(false);
  }, [strategy, selectedRunId]);

  function closeTabletDrawer() {
    setDrawerOpen(false);
    requestAnimationFrame(() => tabletDetailTriggerRef.current?.focus());
  }

  function handleDrawerKeyDown(event) {
    if (event.key === "Escape") {
      event.preventDefault();
      closeTabletDrawer();
      return;
    }
    if (event.key !== "Tab") return;
    const focusable = [...tabletDrawerRef.current.querySelectorAll("button, [href], input, [tabindex]:not([tabindex='-1'])")];
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  const modeBar = (
    <section className="screener-mode-bar" aria-label="스크리너 선택">
      <StrategyModeControl strategy={strategy} onChange={onStrategy} />
    </section>
  );
  if (!currentRun) {
    return (
      <div className="selection-view">
        {modeBar}
        <section className="secondary-view empty-route-state">
          <p>GENERAL / {strategyDisplayName(strategy)}</p>
          {requestedRunMissing ? (
            <>
              <h1>이 선정 기록을 찾을 수 없습니다</h1>
              <span>보관 목록에 없는 회차입니다.</span>
              <button type="button" className="route-back" onClick={onLatest}>최신 선정 보기</button>
            </>
          ) : (
            <>
              <h1>아직 선정 기록이 없습니다</h1>
              <span>첫 선정 결과를 올리면 여기에 표시합니다.</span>
            </>
          )}
        </section>
      </div>
    );
  }

  return (
    <div className="selection-view">
      {modeBar}
          <div className="selection-filter">
            <TextInput
              label="이 회차 종목 검색"
              isLabelHidden
              value={query}
              onChange={setQuery}
              placeholder="티커 또는 회사명"
              startIcon={<Search size={16} strokeWidth={1.8} />}
              hasClear
              width="100%"
              size="md"
            />
          </div>
      <section className="run-header">
        <div className="run-title-row">
          <div>
            <h1>
              <span>{strategyDisplayName(strategy)}</span>
            </h1>
            <p className="strategy-descriptor">{STRATEGIES[strategy].label}</p>
          </div>
          <UpdateBadge date={currentRun.report_date || kstDateKey(currentRun.report_created_at)} suffix="Data" meaning="선정일" />
        </div>
        {isHistorical ? (
          <div className="historical-banner" role="status">
            <span>이전 선정 · {formatDate(currentRun.report_date || currentRun.report_created_at)}</span>
          </div>
        ) : null}
      </section>

      <div className="selection-content">
        <section className="table-panel" aria-labelledby="current-selection-title">
          <div className="section-heading-row table-heading">
            <h2 id="current-selection-title">{isHistorical ? "이전 선정 종목" : "현재 선정 종목"}</h2>
            {query ? <span className="row-hint" aria-live="polite">{recommendations.length} / {allRecommendations.length}개 일치</span> : null}
          </div>
          <RecommendationTable
            recommendations={recommendations}
            hasQuery={Boolean(query.trim())}
            selectedSymbol={resolvedSelected?.symbol}
            transitions={transitions}
            onPreview={onSelectSymbol}
            onOpenDetail={(symbol) => onOpenDetail(currentRun.run_id, symbol)}
          />
        </section>
        <div className="desktop-detail">
          <DetailPanel
            recommendation={resolvedSelected}
            strategy={strategy}
            run={currentRun}
            timeline={selectedTimeline}
            opinion={selectedOpinion}
            isHistorical={isHistorical}
            onOpenFull={() => resolvedSelected && onOpenDetail(currentRun.run_id, resolvedSelected.symbol)}
          />
        </div>
        <button
          type="button"
          className="tablet-detail-trigger"
          ref={tabletDetailTriggerRef}
          onClick={() => setDrawerOpen(true)}
          aria-expanded={drawerOpen}
          aria-controls="tablet-detail-drawer"
          aria-label={`${resolvedSelected?.symbol || "종목"} 상세 열기`}
        >
          <PanelRightOpen size={18} />
          <span>{resolvedSelected?.symbol || "종목"} 상세</span>
        </button>
        {drawerOpen ? (
          <>
            <button type="button" className="drawer-backdrop" aria-label="종목 상세 닫기" onClick={closeTabletDrawer} />
            <div
              id="tablet-detail-drawer"
              ref={tabletDrawerRef}
              className="tablet-detail-drawer is-open"
              role="dialog"
              aria-modal="true"
              aria-label={`${resolvedSelected?.symbol || "종목"} 상세`}
              onKeyDown={handleDrawerKeyDown}
            >
              <DetailPanel
                recommendation={resolvedSelected}
                strategy={strategy}
                run={currentRun}
                timeline={selectedTimeline}
                opinion={selectedOpinion}
                isHistorical={isHistorical}
                onClose={closeTabletDrawer}
                onOpenFull={() => resolvedSelected && onOpenDetail(currentRun.run_id, resolvedSelected.symbol)}
                compact
              />
            </div>
          </>
        ) : null}
      </div>
    </div>
  );
}

function OverviewView({ payload, index, radar, radarStatus, radarNews, briefing, onRadar, onStrategy, onOpenDetail, onPerformance, onHistory }) {
  const latestRuns = Object.keys(STRATEGIES).map((strategy) => {
    const strategyRuns = index.runsByStrategy.get(strategy) || [];
    const run = strategyRuns[0] || null;
    const picks = run ? getIndexedRunRecommendations(index, strategy, run.run_id) : [];
    const changes = getIndexedRunChanges(index, strategy, run?.run_id);
    const added = changes?.added || [];
    const removed = changes?.removed || [];
    const retained = changes?.retained || [];
    const retainedChanges = (changes?.transitions || []).filter((item) => item.status === "RETAINED");
    const rankUp = retainedChanges.filter((item) => item.rankDelta > 0).length;
    const rankDown = retainedChanges.filter((item) => item.rankDelta < 0).length;
    return {
      strategy,
      run,
      picks,
      isBaseline: changes?.isBaseline,
      added,
      removed,
      retained,
      rankUp,
      rankDown,
    };
  });
  const performancePreviews = Object.keys(STRATEGIES).map((strategy) => ({
    strategy,
    cell: getUnifiedPerformanceCell(
      payload.performance,
      payload.performance_backcast,
      strategy,
      "20D",
    ),
  }));
  const hasPerformancePreview = performancePreviews.some((item) => item.cell.aggregate);
  const benchmarkLabel = benchmarkDisplayName(payload.benchmark);
  return (
    <section className="secondary-view overview-view overview-v2">
      <h1 className="sr-only">대시보드</h1>

      {briefing ?? <RunBriefing report={payload.run_briefing} onOpenDetail={onOpenDetail} onRadar={onRadar} />}
      <RadarNews value={radarNews} />
      <RadarSummary delivery={radar} status={radarStatus} onOpen={onRadar} />
      <section className="overview-screening dashboard-panel" aria-labelledby="screening-changes-title">
      <header><h2 id="screening-changes-title">지난 회차와 달라진 종목</h2></header>
      <section className="since-visit" aria-label="지난 회차와 달라진 종목">
        <div className="visit-strategies">
          {latestRuns.map((item) => (
            <button type="button" className="visit-strategy" key={item.strategy} onClick={() => onStrategy(item.strategy)} disabled={!item.run}>
              <span className="visit-strategy-heading">
                <strong>{strategyDisplayName(item.strategy)}</strong><span>{STRATEGIES[item.strategy].label}</span>
                <ChevronRight size={16} aria-hidden="true" />
                {item.run ? <UpdateBadge date={item.run.report_date || kstDateKey(item.run.report_created_at)} suffix="Data" meaning="선정일" /> : null}
              </span>
              {!item.run || item.isBaseline ? (
                <dl className="visit-changes"><div><dt>비교 기준</dt><dd>{item.run ? "첫 선정 기록" : "선정 기록 없음"}</dd></div></dl>
              ) : <dl className="visit-changes">
                <div><dt>새로 선정</dt><dd className={`is-added${item.added.length ? " has-change" : ""}`}>{item.added.length ? `+ ${item.added.join(" · ")}` : "없음"}</dd></div>
                <div><dt>목록에서 빠짐</dt><dd className={`is-removed${item.removed.length ? " has-change" : ""}`}>{item.removed.length ? `− ${item.removed.join(" · ")}` : "없음"}</dd></div>
                <div><dt>선정 유지</dt><dd>{item.retained.length}개 · {item.rankUp}개 상승 · {item.rankDown}개 하락</dd></div>
              </dl>}
            </button>
          ))}
        </div>
        <SectionFooter onClick={onHistory}>전체 선정 기록 보기</SectionFooter>
      </section>

      </section>
      <div className="overview-working-grid">
        <section className="latest-selection-mini dashboard-panel">
          <header><h2>최신 상위 종목</h2></header>
          <div className="mini-strategy-grid">
            {latestRuns.map((item) => (
              <section className="mini-strategy-card" key={item.strategy} aria-label={`${strategyDisplayName(item.strategy)} 상위 종목`}>
                <header>
                  <div><strong>{strategyDisplayName(item.strategy)}</strong><span>{STRATEGIES[item.strategy].label}</span></div>
                  <button type="button" onClick={() => onStrategy(item.strategy)}>{strategyDisplayName(item.strategy)} 전체 보기 <ChevronRight size={14} /></button>
                </header>
                <ol>
                  {item.picks.slice(0, 3).map((pick) => (
                    <li key={`${item.strategy}:${pick.run_id}:${pick.symbol}`}>
                      <button type="button" onClick={() => onOpenDetail(item.strategy, item.run.run_id, pick.symbol)}>
                        <span>{String(pick.recommendation_rank).padStart(2, "0")}</span>
                        <strong>{pick.symbol}</strong>
                        <span className="mini-company">{pick.company_name || ""}</span>
                        <span className={verdictClass(pick.verdict)}>{verdictLabel(pick.verdict)}</span>
                        <b>{formatNumber(pick.score)}</b>
                      </button>
                    </li>
                  ))}
                </ol>
              </section>
            ))}
          </div>
        </section>

        <section className="backcast-preview dashboard-panel">
          <header><h2>{hasPerformancePreview ? "스크리너 성과" : "성과 비교 준비 중"}</h2></header>
          <div className="backcast-preview-body">
            <div className="backcast-performance-list">
              {performancePreviews.map(({ strategy, cell }) => {
                const { aggregate } = cell;
                return (
                <section className="backcast-performance-item" key={strategy} aria-label={`${strategyDisplayName(strategy)} 20거래일 수익률`}>
                  {aggregate ? (
                    <>
                      <p className="backcast-comparison-line">
                        <strong>{strategyDisplayName(aggregate.strategy)} {String(aggregate.horizon).toUpperCase()} <span className={returnTone(aggregate.equal_weight_return)}>{formatPercent(aggregate.equal_weight_return)}</span></strong>
                        <span>vs</span>
                        <strong>{benchmarkLabel} <span className={returnTone(aggregate.qqq_equal_weight_return)}>{formatPercent(aggregate.qqq_equal_weight_return)}</span></strong>
                      </p>
                      <p className={`backcast-outcome market-insight ${returnTone(aggregate.equal_weight_excess_return)}`}>
                        <BenchmarkComparisonCopy benchmarkLabel={benchmarkLabel} excessReturn={aggregate.equal_weight_excess_return} />
                      </p>
                      <span className="backcast-meta">최근 {aggregate.run_count}회 측정 · {benchmarkLabel}보다 높았던 회차 {cell.runSeries.filter((item) => Number(item.excess_return) > 0).length}/{aggregate.run_count}회</span>
                    </>
                  ) : (
                    <>
                      <p className="backcast-comparison-line"><strong>{strategyDisplayName(strategy)} 20D</strong></p>
                      <p className="backcast-pending">선정 종목 전체의 20거래일 수익률이 모이면 표시됩니다.</p>
                    </>
                  )}
                </section>
                );
              })}
            </div>
          </div>
          <SectionFooter onClick={() => onPerformance("MLG")}>수익률 비교 보기</SectionFooter>
        </section>
      </div>
    </section>
  );
}

function ChangeSummary({ summary }) {
  if (!summary || summary.isBaseline) return <span className="history-change is-baseline">첫 선정 기록</span>;
  return (
    <span className="history-change" role="group" aria-label={`새로 선정된 종목 ${summary.added.length}개, 목록에서 빠진 종목 ${summary.removed.length}개, 선정이 유지된 종목 ${summary.retained.length}개`}>
      <i className="is-added">신규 {summary.added.length}</i>
      <i className="is-removed">제외 {summary.removed.length}</i>
      <i>유지 {summary.retained.length}</i>
    </span>
  );
}

function HistoryView({ payload, index, onStrategy }) {
  const [filter, setFilter] = useState("ALL");
  const [historyQuery, setHistoryQuery] = useState("");
  const runs = index.runs;
  const latestRunIds = useMemo(() => new Set(
    Object.keys(STRATEGIES)
      .map((strategy) => runs.find((run) => run.strategy === strategy))
      .filter(Boolean)
      .map((run) => `${run.strategy}:${run.run_id}`),
  ), [runs]);
  const filteredRuns = searchHistoryRuns(index, { strategy: filter, query: historyQuery });

  return (
    <section className="secondary-view history-view">
      <h1 className="sr-only">선정 기록</h1>
      <div className="history-controls">
        <div className="history-strategy-control"><StrategyModeControl strategy={filter} onChange={setFilter} label="엔진 필터" includeAll /></div>
        <TextInput
          label="선정 기록 검색"
          isLabelHidden
          value={historyQuery}
          onChange={setHistoryQuery}
          placeholder="티커·회사명·선정일"
          startIcon={<Search size={16} />}
          hasClear
          width="100%"
          size="md"
        />
        <p className="history-result-count sr-only" aria-live="polite">{historyQuery.trim() ? "검색 결과" : "전체"} {filteredRuns.length}건</p>
      </div>
      <div className="history-column-head" aria-hidden="true">
        <span>전략</span>
        <span>선정일</span>
        <span>선정 종목 수</span>
        <span>{historyQuery.trim() ? "검색 종목 / 구성 변화" : "구성 변화"}</span>
        <span>결과</span>
        <span />
      </div>
      <div className="history-list-v2">
        {filteredRuns.map((run) => {
          const picks = getIndexedRunRecommendations(index, run.strategy, run.run_id);
          const summary = getIndexedRunChanges(index, run.strategy, run.run_id);
          const isLatest = latestRunIds.has(`${run.strategy}:${run.run_id}`);
          const matches = getHistorySearchMatches(index, run, historyQuery);
          const matchedPick = matches.find((item) => item.status !== "EXIT");
          return (
            <button type="button" className="history-run" key={`${run.strategy}:${run.run_id}`} onClick={() => onStrategy(run.strategy, run.run_id, matchedPick?.symbol || "")}>
              <span className="history-engine">{strategyDisplayName(run.strategy)}</span>
              <span className="history-date">{formatDate(run.report_date || run.report_created_at)} {isLatest ? <b>최신</b> : null}</span>
              <span className="history-id">{picks.length}종목</span>
              <span className="history-symbols">
                {matches.length ? matches.map((item) => (
                  <span className="history-match" key={item.symbol}><strong>{item.symbol}</strong><span>{item.status === "EXIT" ? "이 회차에는 선정되지 않음" : `${item.currentRank}위 선정`}</span></span>
                )) : summary?.isBaseline ? `첫 기록 · ${picks.map((item) => item.symbol).join(" · ")}` : (
                  summary?.added.length || summary?.removed.length ? (
                    <>
                      {summary.added.length ? <i className="is-added">+ {summary.added.join(" · ")}</i> : null}
                      {summary.added.length && summary.removed.length ? " / " : null}
                      {summary.removed.length ? <i className="is-removed">− {summary.removed.join(" · ")}</i> : null}
                    </>
                  ) : <i className="is-unchanged">변동 없음</i>
                )}
              </span>
              <ChangeSummary summary={summary} />
              <ChevronRight size={19} />
            </button>
          );
        })}
        {!filteredRuns.length ? <div className="empty-list">일치하는 선정 기록이 없습니다. 티커, 회사명 또는 선정일을 바꿔 보세요.</div> : null}
      </div>
    </section>
  );
}

function StandalonePerformanceView({ payload, strategy, onStrategy }) {
  const [range, setRange] = useState("20D");
  return (
    <section className="secondary-view performance-view">
      <h1 className="sr-only">벤치마크 비교</h1>
      <div className="performance-strategy-control">
        <StrategyModeControl strategy={strategy} onChange={onStrategy} label="성과 비교 전략" />
      </div>
      <PerformancePanel
        strategy={strategy}
        performance={payload.performance}
        backcast={payload.performance_backcast}
        evidenceStatus={payload.evidence_status}
        benchmark={payload.benchmark}
        range={range}
        setRange={setRange}
      />
    </section>
  );
}

function MethodologyView({ benchmark, section, onSection }) {
  const benchmarkLabel = benchmarkDisplayName(benchmark);
  const activeTitle = {
    mlg: "APEX 종목을 고르는 방법",
    tenx: "TENX 종목을 고르는 방법",
    performance: `${benchmarkLabel}과 비교하는 방법`,
    operations: "선정 결과를 올리는 시각",
  }[section];

  return (
    <section className="secondary-view methodology-view">
      <header>
        <h1>선정 기준과 성과 계산</h1>
      </header>

      <div className="method-tabs">
        <TabList value={section} onChange={onSection} size="lg" layout="fill" hasDivider aria-label="방법론 항목">
          <Tab value="mlg" label="APEX 선정 기준" />
          <Tab value="tenx" label="TENX 선정 기준" />
          <Tab value="performance" label="수익률 계산" />
          <Tab value="operations" label="갱신 일정" />
        </TabList>
      </div>

      <div className="method-panel" role="region" aria-label={activeTitle}>
        {section === "mlg" ? (
          <>
            <section className="method-hero-card">
              <div><p>APEX</p><h2>중대형 성장주 Top 10</h2><span>실적과 현금흐름을 확인할 수 있고 애널리스트 전망이 있는 미국 중대형 성장주를 찾습니다.</span></div>
              <dl><div><dt>시가총액</dt><dd>100억 달러 이상</dd></div><div><dt>평가 초점</dt><dd>실적·재무·가격</dd></div><div><dt>선정 종목</dt><dd>상위 종목 10개</dd></div></dl>
            </section>
            <div className="method-content-grid">
              <section className="method-card is-wide">
                <h3>선별 흐름</h3>
                <ol className="method-steps">
                  <li><b>1</b><div><strong>투자 대상 확인</strong><span>미국 보통주 중 시가총액 50억 달러 이상, 주가 5달러 이상, 평균 거래량 20만 주 이상에서 후보를 찾습니다.</span></div></li>
                  <li><b>2</b><div><strong>성장성과 재무 확인</strong><span>매출과 주당순이익(EPS)의 성장, 현금흐름, 부채와 실적 전망을 검토합니다.</span></div></li>
                  <li><b>3</b><div><strong>필수 조건 검증</strong><span>시가총액 100억 달러 이상과 성장·재무 기준을 충족하는지 확인합니다.</span></div></li>
                  <li><b>4</b><div><strong>상위 종목 10개 선정</strong><span>조건을 통과한 후보를 최종 점수순으로 정렬합니다.</span></div></li>
                </ol>
              </section>
              <section className="method-card">
                <h3>필수 조건</h3>
                <ul className="method-checks">
                  <li><span>잉여현금흐름(FCF)</span><strong>0 초과</strong></li>
                  <li><span>Rule of 40</span><strong>30% 이상</strong></li>
                  <li><span>매출 성장</span><strong>10% 이상</strong></li>
                  <li><span>주당순이익 성장</span><strong>20% 이상</strong></li>
                  <li><span>3년 연평균 매출 성장률</span><strong>11% 이상</strong></li>
                  <li><span>실적 전망·부채·미국 증권거래위원회(SEC) 공시</span><strong>필수 검증 통과</strong></li>
                </ul>
              </section>
              <section className="method-card">
                <h3>점수 구성 · 100점</h3>
                <dl className="method-weights">
                  <div><dt>핵심 성장 조건</dt><dd>20</dd></div><div><dt>주당순이익 전망</dt><dd>18</dd></div><div><dt>주가 부담</dt><dd>17</dd></div>
                  <div><dt>매출 전망</dt><dd>15</dd></div><div><dt>사업의 경쟁 우위</dt><dd>10</dd></div><div><dt>애널리스트 신호</dt><dd>8</dd></div>
                  <div><dt>사업 소식</dt><dd>6</dd></div><div><dt>부채 품질</dt><dd>4</dd></div><div><dt>애널리스트 평균 전망</dt><dd>2</dd></div>
                </dl>
              </section>
            </div>
            <div className="method-note"><Badge variant="green" label="핵심 후보" /><Badge variant="yellow" label="관찰 후보" /><span>후보 유형은 결과를 해석하는 데 참고합니다. 순위는 최종 점수로 정합니다.</span></div>
          </>
        ) : null}

        {section === "tenx" ? (
          <>
            <section className="method-hero-card">
              <div><p>TENX</p><h2>중소형 초고속 성장주 Top 5</h2><span>성장 전망과 현재 주가, 사업에서 남는 현금을 함께 평가합니다.</span></div>
              <dl><div><dt>시가총액</dt><dd>20억~500억 달러</dd></div><div><dt>평가 초점</dt><dd>성장·가격·현금</dd></div><div><dt>선정 종목</dt><dd>상위 종목 5개</dd></div></dl>
            </section>
            <div className="method-content-grid">
              <section className="method-card is-wide">
                <h3>선별 흐름</h3>
                <ol className="method-steps">
                  <li><b>1</b><div><strong>투자 대상 확인</strong><span>시가총액 20억~500억 달러인 미국 보통주의 거래 조건을 확인합니다.</span></div></li>
                  <li><b>2</b><div><strong>동반 성장 확인</strong><span>매출과 매출총이익이 연평균 20% 이상, 가장 최근 연도에는 전년보다 10% 이상 성장해야 합니다.</span></div></li>
                  <li><b>3</b><div><strong>성장·가격·현금 평가</strong><span>앞으로 두 회계연도의 매출 전망, 주가 부담, 조정한 영업현금을 평가합니다.</span></div></li>
                  <li><b>4</b><div><strong>상위 종목 5개 선정</strong><span>조건을 통과한 후보를 최종 점수순으로 정렬합니다.</span></div></li>
                </ol>
              </section>
              <section className="method-card">
                <h3>필수 조건</h3>
                <ul className="method-bullets">
                  <li>성장 이력: 최근 최대 2년 연평균 + 최신 전년 대비</li>
                  <li>성장 전망: 애널리스트 매출 예상</li>
                  <li>사업에서 남는 현금: 운전자본·주식보상을 조정한 영업현금에서 설비투자 비용(CAPEX)을 뺍니다.</li>
                  <li>미국 주식예탁증서(ADR), 리츠와 지정 업종은 투자 대상에서 제외합니다.</li>
                </ul>
              </section>
              <section className="method-card">
                <h3>점수 구성 · 100점</h3>
                <dl className="method-weights">
                  <div><dt>성장 기여</dt><dd>최대 42점</dd></div><div><dt>가격 기여</dt><dd>최대 33점</dd></div>
                  <div><dt>현금 기여</dt><dd>최대 25점</dd></div>
                </dl>
                <details className="method-formula-details">
                  <summary>점수 계산식 보기<ChevronRight size={16} aria-hidden="true"/></summary>
                  <p className="tenx-score-formula">42GV + 33GY + 25GCV</p>
                  <p>G 성장 전망 · Y 비용·가격 대비 사업기여<br />C 현금 품질 · V 가격부담 반영</p>
                  <p>2026년 12월 3일부터 적용되는 운영 기준은 CAPEX 차감 전 0%, 차감 후 100%입니다. 최근 두 회계연도의 현금 점수를 50:50으로 반영합니다.</p>
                  <p>V = 두 전망연도 (1+B)<sup>−0.25</sup>의 평균<br />B = 전망 매출총이익 대비 가격부담 ÷ 20</p>
                </details>
              </section>
            </div>
          </>
        ) : null}

        {section === "performance" ? (
          <>
            <section className="method-hero-card">
              <div><p>PERFORMANCE</p><h2>{benchmarkLabel}과 같은 거래일로 비교</h2><span>선정 종목과 비교 대상에 같은 거래일을 적용해 20·60·120거래일 수익률을 비교합니다.</span></div>
              <dl><div><dt>계산 시작</dt><dd>첫 정규장 시가</dd></div><div><dt>측정 기간</dt><dd>20·60·120거래일</dd></div><div><dt>평균</dt><dd>종목별 같은 비중</dd></div></dl>
            </section>
            <div className="method-content-grid">
              <section className="method-card is-wide">
                <h3>산식</h3>
                <div className="formula-stack">
                  <code>종목 수익률 = 관측일 조정종가 ÷ 진입일 조정시가 − 1</code>
                  <code>{benchmarkLabel} 수익률 = 같은 관측일 조정종가 ÷ 같은 진입일 조정시가 − 1</code>
                  <code>초과수익률 = 전략 수익률 − {benchmarkLabel} 수익률</code>
                </div>
              </section>
              <section className="method-card">
                <h3>집계 순서</h3>
                <ol className="method-numbered">
                  <li>각 추천 종목의 수익률을 계산</li>
                  <li>APEX는 종목 10개, TENX는 5개의 수익률이 모두 있는 회차만 평균</li>
                  <li>회차별 평균을 다시 평균</li>
                  <li>{benchmarkLabel}보다 수익률이 높았던 회차의 비율을 표시</li>
                </ol>
              </section>
              <section className="method-card">
                <h3>숫자에 포함되는 조건</h3>
                <ul className="method-bullets">
                  <li>정기 선정으로 확정된 종목</li>
                  <li>종목과 {benchmarkLabel}의 시작일과 측정일이 같은 거래일</li>
                  <li>계산에 쓸 수 있는 시가와 종가</li>
                  <li>가격이 누락되거나 관측 기간이 끝나지 않은 결과는 제외</li>
                </ul>
              </section>
            </div>
            <p className="method-note">같은 종목이 다시 선정되면 회차별로 계산합니다. 수수료와 주문 가격 차이는 계산에서 뺍니다.</p>
          </>
        ) : null}

        {section === "operations" ? (
          <>
            <section className="method-hero-card">
              <div><p>UPDATES</p><h2>주 2회 종목 선정</h2><span>아래 시각에 선정을 시작합니다. 결과를 확인한 뒤 화면에 올립니다. 시각은 한국 기준입니다.</span></div>
              <dl><div><dt>APEX</dt><dd>수·토 09:00</dd></div><div><dt>TENX</dt><dd>화·금 09:00</dd></div><div><dt>가격 갱신</dt><dd>화–토 07:30</dd></div></dl>
            </section>
            <div className="method-content-grid">
              <section className="method-card">
                <h3>결과가 반영되는 시점</h3>
                <p>APEX와 TENX가 확인한 선정 결과를 같은 점수와 순위로 표시합니다.</p>
                <p>선정 종목과 {benchmarkLabel}의 같은 거래일 가격을 확인하면 수익률을 표시합니다.</p>
              </section>
              <section className="method-card">
                <h3>업데이트가 늦어질 때</h3>
                <ul className="method-bullets">
                  <li>새 결과를 확인하는 동안 마지막으로 확인한 결과를 보여 줍니다.</li>
                  <li>선정일과 종가가 기록된 거래일은 각각 표시합니다.</li>
                </ul>
              </section>
            </div>
          </>
        ) : null}
      </div>

      <details className="method-data-grades">
        <summary>어떤 기록으로 계산하나요<ChevronRight size={16} aria-hidden="true"/></summary>
        <dl>
          <div><dt>공식 측정</dt><dd>실제로 결과를 공개한 시각을 기준으로, 그 뒤 처음 열린 정규장의 시가부터 계산합니다.</dd></div>
          <div><dt>과거 가격으로 계산</dt><dd>기록을 확정한 뒤 처음 열린 정규장의 시가부터 계산합니다.</dd></div>
          <div><dt>측정 대기</dt><dd>측정 기간이 끝나고 선정 종목의 가격이 모두 모이면 표시합니다.</dd></div>
          <div><dt>TENX 과거 이력</dt><dd>이전 엔진의 선정 기록은 당시 기준으로 보관합니다. 성과를 볼 때는 해당 회차의 선정 기준을 적용합니다.</dd></div>
        </dl>
      </details>
    </section>
  );
}

function FullDetailView({ payload, index, route, onBack }) {
  const run = index.runByKey.get(`${route.strategy}:${route.runId}`) || null;
  const recommendation = getIndexedRecommendation(index, route.strategy, route.runId, route.symbol);
  const timeline = getSymbolTimeline(index, route.strategy, route.symbol);

  if (!run || !recommendation) {
    return (
      <section className="secondary-view empty-route-state">
        <p>GENERAL / DETAIL</p>
        <h1>이 종목의 선정 기록을 찾을 수 없습니다</h1>
        <span>보관 목록에 없는 종목 또는 회차입니다.</span>
        <button type="button" className="route-back detail-back-button" aria-label="선정 목록으로 돌아가기" onClick={onBack}><ArrowLeft size={14} aria-hidden="true" />선정 목록</button>
      </section>
    );
  }

  return (
    <section className="full-detail-view">
      <header className="full-detail-header">
        <button type="button" className="route-back detail-back-button" aria-label="선정 목록으로 돌아가기" onClick={onBack}><ArrowLeft size={14} aria-hidden="true" />선정 목록</button>
        <div>
          <p>{strategyDisplayName(route.strategy)} · {STRATEGIES[route.strategy].label}</p>
          <span>{formatDate(run.report_date || run.report_created_at)} 선정</span>
        </div>
      </header>
      <DetailPanel
        key={`${route.strategy}:${route.runId}:${route.symbol}`}
        recommendation={recommendation}
        strategy={route.strategy}
        run={run}
        timeline={timeline}
        opinion={getIndexedStockBriefing(index, route.strategy, route.runId, route.symbol)}
        isHistorical={String(index.runsByStrategy.get(route.strategy)?.[0]?.run_id) !== String(run.run_id)}
        full
      />
    </section>
  );
}

export function Dashboard({ payload, radar, radarStatus, radarNews, seasonality, onLock, reviewContext = null, reviewBriefing = null }) {
  const [route, navigate] = useHashRoute();
  const [globalQuery, setGlobalQuery] = useState("");
  const [selectionQuery, setSelectionQuery] = useState("");
  const [previewSymbols, setPreviewSymbols] = useState({});
  const mainRef = useRef(null);
  const previousRouteRef = useRef(null);
  const index = useMemo(() => createDashboardIndex(payload), [payload]);
  const searchResults = useMemo(() => searchSecurities(index, globalQuery), [index, globalQuery]);
  const strategy = route.strategy || "MLG";
  const latestStrategyRun = index.runsByStrategy.get(strategy)?.[0];
  const routeKey = serializeHashRoute(
    route.view === "selection"
      && route.runId
      && String(route.runId) === String(latestStrategyRun?.run_id)
      ? { ...route, runId: null }
      : route,
  );

  useEffect(() => {
    const previousRoute = previousRouteRef.current;
    const changedOnlyMethodologySection = previousRoute?.view === "methodology"
      && route.view === "methodology"
      && previousRoute.section !== route.section;
    previousRouteRef.current = route;
    const frame = requestAnimationFrame(() => {
      if (changedOnlyMethodologySection) return;
      window.scrollTo({ top: 0, left: 0, behavior: "auto" });
      mainRef.current?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [route, routeKey]);

  const radarModel = modelLabel(radar);
  useEffect(() => { document.title = routeDocumentTitle(route, radarModel); }, [route, radarModel]);

  const selectStrategy = useCallback((nextStrategy, runId = null, initialQuery = "") => {
    setGlobalQuery("");
    setSelectionQuery(initialQuery);
    navigate({ view: "selection", strategy: nextStrategy, runId });
  }, [navigate]);

  function navigateItem(id) {
    setGlobalQuery("");
    if (id === "screener") {
      const available = Object.keys(STRATEGIES).find(key => index.runsByStrategy.get(key)?.length);
      selectStrategy(latestStrategyRun ? strategy : available || strategy);
      return;
    }
    if (id === "performance") {
      navigate({ view: "performance", strategy });
      return;
    }
    navigate({ view: id, strategy });
  }

  function openSearchResult(result) {
    setGlobalQuery("");
    setSelectionQuery("");
    navigate({
      view: "detail",
      strategy: result.strategy,
      runId: result.runId,
      symbol: result.symbol,
    });
  }

  let content;
  if (route.view === "overview") {
    content = (
      <OverviewView
        radar={radar}
        radarStatus={radarStatus} radarNews={radarNews}
        briefing={reviewBriefing}
        onRadar={() => navigate({ view: "radar", strategy })}
        payload={payload}
        index={index}
        onStrategy={selectStrategy}
        onOpenDetail={(nextStrategy, runId, symbol) => navigate({ view: "detail", strategy: nextStrategy, runId, symbol })}
        onHistory={() => navigate({ view: "history", strategy })}
        onPerformance={(nextStrategy) => navigate({ view: "performance", strategy: nextStrategy })}
      />
    );
  } else if (route.view === "radar") {
    content = <RadarView delivery={radar} status={radarStatus} radarNews={radarNews} seasonality={seasonality} />;
  } else if (route.view === "history") {
    content = <HistoryView payload={payload} index={index} onStrategy={selectStrategy} />;
  } else if (route.view === "performance") {
    content = (
      <StandalonePerformanceView
        payload={payload}
        strategy={strategy}
        onStrategy={(nextStrategy) => navigate({ view: "performance", strategy: nextStrategy })}
      />
    );
  } else if (route.view === "methodology") {
    content = (
      <MethodologyView
        benchmark={payload.benchmark}
        section={route.section || "mlg"}
        onSection={(section) => navigate({ view: "methodology", section })}
      />
    );
  } else if (route.view === "detail") {
    content = (
      <FullDetailView
        payload={payload}
        index={index}
        route={route}
        onBack={() => navigate({ view: "selection", strategy, runId: route.runId })}
      />
    );
  } else {
    content = (
      <SelectionView
        payload={payload}
        index={index}
        strategy={strategy}
        query={selectionQuery}
        setQuery={setSelectionQuery}
        selectedRunId={route.runId}
        selectedSymbol={previewSymbols[strategy] || null}
        onSelectSymbol={(symbol) => setPreviewSymbols((current) => ({ ...current, [strategy]: symbol }))}
        onOpenDetail={(runId, symbol) => navigate({ view: "detail", strategy, runId, symbol })}
        onLatest={() => selectStrategy(strategy)}
        onStrategy={selectStrategy}
      />
    );
  }

  return (
    <div className={`app-shell view-${route.view}`}>
      <a className="skip-link" href="#main-content">본문으로 건너뛰기</a>
      <BrandHeader
        activeView={route.view}
        strategy={strategy}
        query={globalQuery}
        setQuery={setGlobalQuery}
        searchResults={searchResults}
        onOpenSearchResult={openSearchResult}
        onLock={onLock}
      />
      <SideNav activeView={route.view} onNavigate={navigateItem} onLock={onLock} />
      <main className="workspace" id="main-content" ref={mainRef} tabIndex={-1}>{reviewContext}{content}</main>
      <MobileNav activeView={route.view} onNavigate={navigateItem} />
    </div>
  );
}

export function App() {
  const [envelope, setEnvelope] = useState(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [payload, setPayload] = useState(null);
  const [radar, setRadar] = useState(null);
  const [radarStatus, setRadarStatus] = useState(null);
  const [seasonality, setSeasonality] = useState(null);
  const [radarNews, setRadarNews] = useState(null);
  const radarRequest = useRef(null);
  const unlockGeneration = useRef(0);
  const [dashboardRevision, setDashboardRevision] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const payloadUrl = `${import.meta.env.BASE_URL}data/payload.enc.json?v=${encodeURIComponent(__BUILD_ID__)}`;
    fetch(payloadUrl, { signal: controller.signal, cache: "no-store" })
      .then((response) => {
        if (!response.ok) throw new Error(`Encrypted payload unavailable (${response.status})`);
        return response.text();
      })
      .then(parseEnvelope)
      .then(setEnvelope)
      .catch((error) => {
        if (error.name !== "AbortError") {
          console.warn("Screener payload load failed", error.name);
          setLoadFailed(true);
        }
      });
    return () => controller.abort();
  }, [loadAttempt]);

  function retryLoad() {
    setEnvelope(null);
    setLoadFailed(false);
    setLoadAttempt((attempt) => attempt + 1);
  }

  useEffect(() => {
    if (!payload) document.title = "GENERAL SCREENER";
  }, [payload]);

  async function unlock(passphrase) {
    const decrypted = await decryptEnvelope(envelope, passphrase);
    try {
      const validated = assertDashboardPayload(decrypted, {omitInvalidBriefing: true});
      setPayload(assertDashboardPayload(quarantineDashboardPayload(validated), {omitInvalidBriefing: true}));
    } catch {
      throw new DashboardPayloadError();
    }
    const generation = ++unlockGeneration.current;
    radarRequest.current?.abort();
    const controller = new AbortController();
    radarRequest.current = controller;
    setRadar(null);
    setRadarStatus(null);
    setSeasonality(null);
    setRadarNews(null);
    if(import.meta.env.VITE_GPT_NEWS_ENABLED === "true") {
      loadRadarNewsDelivery(`${import.meta.env.BASE_URL}data/radar-news.enc.json`, passphrase, controller.signal)
        .then(value => { if(unlockGeneration.current === generation) setRadarNews(value); })
        .catch(() => { if(unlockGeneration.current === generation) setRadarNews({schema_version:'radar_news_v1',status:'unavailable',affects_beta:false,events:[]}); });
    }
    loadSeasonalityDelivery(`${import.meta.env.BASE_URL}data/radar-seasonality.enc.json`, passphrase, controller.signal)
      .then(value => { if (unlockGeneration.current === generation) setSeasonality(value); })
      .catch(() => { if (unlockGeneration.current === generation) setSeasonality(null); });
    loadOptionalRadarDelivery(`${import.meta.env.BASE_URL}data/radar-observation.json`, `${import.meta.env.BASE_URL}data/market-radar.enc.json`, passphrase, controller.signal,
      status => { if (unlockGeneration.current === generation) setRadarStatus(status); })
      .then(value => { if (unlockGeneration.current === generation) setRadar(value); })
      .catch(() => { if (unlockGeneration.current === generation) setRadar(null); });
  }

  function lock() {
    unlockGeneration.current += 1;
    radarRequest.current?.abort();
    setRadar(null);
    setRadarStatus(null);
    setSeasonality(null);
    setRadarNews(null);
    setPayload(null);
  }

  useEffect(() => () => radarRequest.current?.abort(), []);

  return (
    <Theme theme={neutralTheme} mode="dark">
      {payload ? (
        <AppErrorBoundary
          key={dashboardRevision}
          onRetry={() => setDashboardRevision((current) => current + 1)}
          onLock={lock}
        >
          <Dashboard payload={payload} radar={radar} radarStatus={radarStatus} radarNews={radarNews} seasonality={seasonality} onLock={lock} />
        </AppErrorBoundary>
      ) : (
        <UnlockScreen envelope={envelope} loadFailed={loadFailed} onRetryLoad={retryLoad} onUnlock={unlock} />
      )}
    </Theme>
  );
}

