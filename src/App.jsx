import { RunBriefing } from "./features/qualitative/RunBriefing.jsx";
import { loadRadarNewsDelivery } from "./features/qualitative/news-envelope.js";
import { StockBriefing, RadarNews, OverviewBriefing } from "./features/qualitative/Briefing.jsx";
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
import { decryptEnvelope, EnvelopeDecryptionError, EnvelopeValidationError } from "./crypto/envelope.js";
import { AppErrorBoundary } from "./components/AppErrorBoundary.jsx";
import { assertDashboardPayload } from "./data/contract.js";
import { quarantineDashboardPayload } from "./data/payload-quarantine.js";
import { ReturnComparisonChart } from "./features/performance/ReturnComparisonChart.jsx";
import { UpdateBadge, SectionDisclosure, SectionFooter } from "./components/SectionElements.jsx";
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
  readableTenxText,
  compactTenxFacts,
  getSymbolTimeline,
  getUnifiedPerformanceCell,
  PERFORMANCE_RUN_LIMIT,
  parseHashRoute,
  resolveSelectedRun,
  searchHistoryRuns,
  getHistorySearchMatches,
  securitySearchTerms,
  searchSecurities,
  serializeHashRoute,
} from "./data/dashboard-model.js";

const STRATEGIES = Object.freeze({
  MLG: { label: "중대형 성장주", pickLabel: "10 PICKS", version: "MLG v1" },
  TENX: { label: "텐베거 유망주", pickLabel: "5 PICKS", version: "TENX" },
});

const HORIZONS = Object.freeze(["20D", "60D", "120D"]);

const RISK_LABELS = Object.freeze({
  "ENTRY TIMING WARNING": "진입 시점",
  "RSI WARNING STATUS": "RSI 경고",
  "EVENT RISK STATUS": "이벤트 근거",
  "DATA STATUS": "데이터 상태",
  NOTE: "참고",
});

const RISK_VALUES = Object.freeze({
  clear: "경고 없음",
  available: "확인 가능",
  unavailable: "미수록",
  unknown: "확인 불가",
  true: "해당",
  false: "해당 없음",
  fundamental: "펀더멘털",
  data_quality: "데이터 품질",
  growth: "성장 지속성",
  business: "사업 모델",
  valuation: "밸류에이션",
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

function routeDocumentTitle(route) {
  if (route?.view === "detail" && route.symbol) return `${route.symbol} 상세 | GENERAL SCREENER`;
  if (route?.view === "selection") return `${route.strategy || "MLG"} 스크리너 | GENERAL SCREENER`;
  if (route?.view === "performance") return `${route.strategy || "MLG"} 성과 | GENERAL SCREENER`;
  const labels = {
    radar: "시장 신호 (Beta)",
    overview: "개요",
    history: "실행 이력",
    methodology: "방법론",
  };
  return `${labels[route?.view] || "개요"} | GENERAL SCREENER`;
}

function verdictLabel(verdict) {
  const normalized = String(verdict || "").trim().toUpperCase();
  if (normalized === "PASS") return "핵심 후보";
  if (normalized === "RELATIVE_TOP5") return "상위 후보";
  if (normalized === "WATCH" || normalized === "AUDIT") return "관찰 후보";
  if (normalized === "FAIL") return "예비 후보";
  return verdict || "—";
}

function verdictClass(verdict) {
  const normalized = String(verdict || "").toUpperCase();
  if (normalized === "RELATIVE_TOP5") return "is-investable";
  if (normalized === "FAIL" || normalized.includes("탈락") || normalized.includes("제외")) return "is-negative";
  if (normalized.includes("관찰") || normalized === "WATCH" || normalized === "AUDIT") return "is-watch";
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
  if (status === "NEW") return "신규 진입";
  if (status === "RE-ENTRY") return "재진입";
  if (status === "EXIT") return "제외";
  if (transition?.rankingBasisChanged) return "순위 기준 변경";
  if (transition?.scoreBasisChanged) return "산식 변경";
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
    const handleHashChange = () => setRoute(parseHashRoute(window.location.hash));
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

function UnlockScreen({ envelope, envelopeError, onUnlock }) {
  const [passphrase, setPassphrase] = useState("");
  const [error, setError] = useState("");
  const [isUnlocking, setIsUnlocking] = useState(false);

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
      if (error instanceof DashboardPayloadError) {
        setError("데이터를 복호화했지만 스크리너 형식을 확인하지 못했습니다. 게시된 데이터를 확인해 주세요.");
      } else if (error instanceof EnvelopeDecryptionError) {
        setError("암호문구가 맞지 않거나 데이터가 손상되었습니다.");
      } else if (error instanceof EnvelopeValidationError) {
        setError("암호화된 파일 형식을 확인하지 못했습니다. 게시된 데이터를 확인해 주세요.");
      } else {
        setError("현재 환경에서 스크리너 데이터를 열 수 없습니다.");
      }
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
        <p className="eyeline">PRIVATE TERMINAL ACCESS</p>
        <h1 id="unlock-title">GENERAL SCREENER</h1>
        <form onSubmit={submit} className="unlock-form">
          <TextInput
            type="password"
            label="PASSWORD"
            value={passphrase}
            onChange={setPassphrase}
            placeholder="********"
            width="100%"
            size="lg"
            hasAutoFocus
            isDisabled={!envelope || Boolean(envelopeError)}
            autoComplete="current-password"
          />
          {error ? <p className="form-error" role="alert">{error}</p> : null}
          {envelopeError ? <p className="form-error" role="alert">{envelopeError}</p> : null}
          <Button
            type="submit"
            label={envelope ? "OPEN GENERAL SCREENER" : "LOADING ENCRYPTED DATA"}
            variant="primary"
            size="lg"
            width="100%"
            isDisabled={!envelope || !passphrase || Boolean(envelopeError)}
            isLoading={isUnlocking}
          />
        </form>
      </section>
    </main>
  );
}

function StrategyModeControl({ strategy, onChange, label = "스크리닝 전략", includeAll = false }) {
  return (
    <SegmentedControl value={strategy} onChange={onChange} label={label} size="md" layout="fill">
      {includeAll&&<SegmentedControlItem value="ALL" label="전체" />}
      <SegmentedControlItem value="MLG" label={includeAll?"MLG":"MLG 중대형 성장주"} />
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
        {["selection", "detail", "performance"].includes(activeView) ? <strong>{strategy}</strong> : null}
      </div>
      <div
        className={`top-search ${mobileSearchOpen ? "is-open" : ""}`}
        id={searchPanelId}
        role="search"
        aria-label="전체 실행 종목 검색"
        ref={searchWrapRef}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            setQuery("");
            if (mobileSearchOpen) closeMobileSearch();
          }
        }}
      >
        <TextInput
          label="전체 실행 종목 검색"
          isLabelHidden
          value={query}
          onChange={setQuery}
          onKeyDown={(event) => {
            if (event.key !== "ArrowDown" || !searchResults.length) return;
            event.preventDefault();
            searchWrapRef.current?.querySelector(".global-search-results button")?.focus();
          }}
          placeholder="전체 기록에서 티커·회사명 검색"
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
          <div className="global-search-results" id={searchResultsId} aria-live="polite" aria-label="전체 실행 종목 검색 결과">
            {searchResults.length ? searchResults.map((result) => (
              <button
                type="button"
                key={`${result.strategy}:${result.runId}:${result.symbol}`}
                onClick={() => openSearchResult(result)}
              >
                <span className="global-search-symbol">{result.symbol}</span>
                <span className="global-search-company">{result.companyName || "회사명 미수록"}</span>
                <span className="global-search-context">{result.strategy} · {result.reportDate} · {formatNumber(result.score)}점</span>
                <ChevronRight size={16} aria-hidden="true" />
              </button>
            )) : <p>일치하는 종목이 없습니다.</p>}
          </div>
        ) : null}
      </div>
      <button
        type="button"
        className="mobile-search-trigger"
        ref={searchTriggerRef}
        aria-label="전체 실행 종목 검색 열기"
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
        <button type="button" title="Lock" aria-label="스크리너 잠금" onClick={onLock}><LogOut size={20} /></button>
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

function RecommendationTable({ recommendations, selectedSymbol, transitions, onPreview, onOpenDetail }) {
  return (
    <div className="recommendation-table-wrap">
      <table className="recommendation-table">
        <thead>
          <tr>
            <th scope="col">순위</th>
            <th scope="col">종목</th>
            <th scope="col" className="company-column">회사</th>
            <th scope="col">판정</th>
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
                  aria-label={`${item.symbol}, ${item.company_name || "회사명 미수록"}, ${item.recommendation_rank}위, ${verdictLabel(item.verdict)}, 미리보기`}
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
                <button type="button" onClick={() => onOpenDetail(item.symbol)} aria-label={`${item.symbol}, ${item.company_name || "회사명 미수록"}, ${item.recommendation_rank}위, ${verdictLabel(item.verdict)}, 상세 보기`}>
                  <ChevronRight size={17} aria-hidden="true" />
                </button>
              </td>
            </tr>
          );})}
        </tbody>
      </table>
      <ol className="recommendation-mobile-list" aria-label="공식 추천 목록">
        {recommendations.map((item) => {
          const transition = transitions?.get(item.symbol);
          return (
          <li key={`mobile:${item.run_id}:${item.signal_id || item.symbol}`}>
            <button
              type="button"
              className={item.symbol === selectedSymbol ? "is-selected" : ""}
              aria-current={item.symbol === selectedSymbol ? "true" : undefined}
              aria-label={`${item.symbol}, ${item.company_name || "회사명 미수록"}, ${item.recommendation_rank}위, ${verdictLabel(item.verdict)}, 상세 보기`}
              onClick={() => onOpenDetail(item.symbol)}
            >
              <span className="mobile-rank">{String(item.recommendation_rank).padStart(2, "0")}</span>
              <span className="mobile-security">
                <strong>{item.symbol}</strong>
                <small>{item.company_name || "회사명 미수록"}</small>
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
        <div className="empty-list">현재 실행에서 검색 조건과 일치하는 종목이 없습니다.</div>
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
          <dt>{item.label}</dt>
          <dd className={item.tone ? `is-${item.tone}` : ""} title={String(item.value)}>{item.value}</dd>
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
          <strong>{item.label}</strong>
          <span>{item.value}</span>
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
          <strong>{humanizeRiskLabel(item.label)}</strong>
          <span>{humanizeRiskValue(item.value)}</span>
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
            <th scope="col">선정일</th><th scope="col">변화</th><th scope="col">미선정 횟수</th>
            <th scope="col">순위</th><th scope="col">점수</th><th scope="col">점수 변화</th><th scope="col">연속 선정</th>
          </tr>
        </thead>
        <tbody>
          {entries.map((entry) => (
            <tr key={`${entry.runId}:${entry.status}`}>
              <td>{formatDate(entry.reportDate || entry.reportCreatedAt)}</td>
              <td className={`timeline-state is-${entry.status.toLowerCase()}`}>{entry.isBaseline ? "첫 기록" : { NEW: "신규 진입", "RE-ENTRY": "재진입", RETAINED: "유지", EXIT: "제외" }[entry.status] || entry.status}</td>
              <td>{entry.missingRunCount ? `${entry.missingRunCount}회` : "—"}</td>
              <td>{entry.currentRank ?? "—"}</td>
              <td>{formatNumber(entry.currentScore)}</td>
              <td>{entry.rankingBasisChanged ? "순위 기준 변경" : entry.scoreBasisChanged ? "산식 변경" : entry.status === "NEW" ? "—" : formatSigned(entry.scoreDelta)}</td>
              <td>{entry.status === "EXIT" ? "종료" : `${entry.streak}회`}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function DetailPanel({ recommendation, strategy, run, timeline, opinion, onClose, onOpenFull, compact = false, full = false }) {
  if (!recommendation) {
    return <aside className="detail-panel empty-detail">종목을 선택하면 상세 근거가 표시됩니다.</aside>;
  }
  const detail = getRecommendationDetail(recommendation);
  const briefing = stockBriefing(recommendation);
  const nativeTenx = recommendation.strategy === "TENX" && detail.scoreBreakdown?.score_name === "tenx_score";
  const visibleDrivers = nativeTenx
    ? detail.drivers.map((item) => ({ ...item, basis: null, value: readableTenxText(item.value) }))
    : detail.drivers;
  const tenxFacts = nativeTenx ? compactTenxFacts(detail) : null;
  const dataCautions = tenxFacts?.points.filter((item) => item.label === "자료 상태") || [];
  const hasCurrentPrice = hasValue(recommendation.current_price);
  const displayCurrentPrice = hasCurrentPrice ? formatPrice(recommendation.current_price) : "업데이트 대기";
  const latestTimeline = timeline?.entries?.find((entry) => entry.recommendation) || null;
  const timingFacts = [
    { label: "단기 과열", value: HEAT_LABELS[detail.timing?.heat] || detail.timing?.heat, tone: detail.timing?.heat === "high" ? "amber" : null },
    { label: "RSI (14일)", value: hasValue(detail.timing?.rsi14) ? formatNumber(detail.timing.rsi14, 1) : null },
    { label: "진입 시 유의", value: detail.timing?.warning, tone: detail.timing?.warning ? "amber" : null },
    { label: "지표 기준일", value: detail.timing?.price_as_of },
  ];
  const factItems = [
    ...timingFacts,
    { label: "섹터", value: recommendation.sector },
    { label: "업종", value: recommendation.industry },
    { label: "선정 횟수", value: timeline?.selectedRunCount ? `${timeline.selectedRunCount}회` : null },
    { label: "직전 순위", value: latestTimeline?.previousRank },
  ];
  const knownFacts = [
    { label: "공식 순위", value: String(recommendation.recommendation_rank).padStart(2, "0") },
    { label: "전략 점수", value: formatNumber(recommendation.score) },
    { label: "최근 종가", value: displayCurrentPrice },
    { label: "선정 당시 가격", value: formatPrice(recommendation.screening_price) },
    { label: "후보 상태", value: verdictLabel(recommendation.verdict) },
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
            <div className="dossier-primary-score"><dt>전략 점수</dt><dd>{formatNumber(recommendation.score)}</dd></div>
            <div><dt>순위</dt><dd>{String(recommendation.recommendation_rank).padStart(2, "0")}</dd></div>
            <div><dt>후보 상태</dt><dd className={verdictClass(recommendation.verdict)}>{verdictLabel(recommendation.verdict)}</dd></div>
            <div><dt>최근 종가</dt><dd>{displayCurrentPrice}{hasCurrentPrice ? <small className="metric-as-of">{recommendation.current_price_as_of} 기준</small> : null}</dd></div>
          </dl>
        </header>
        <StockOpinion symbol={recommendation.symbol} opinion={opinion} />
        <SectionDisclosure className="dossier-evidence" title="판단 근거">
          <div className="dossier-grid">
            <section className="dossier-block">
              <h2>선정 근거</h2>
              <EvidenceList items={primaryEvidence} />
              {detail.catalyst ? <p className="detail-catalyst">{nativeTenx ? "두 전망연도의 성장률은 같은 기준연도 대비 애널리스트 예상치입니다." : detail.catalyst}</p> : null}
            </section>

            <section className="dossier-block">
              <h2>유의할 점</h2>
              {detail.risks.length ? <RiskList risks={detail.risks} /> : !dataCautions.length ? <p>이 실행에 별도 위험 설명이 수록되지 않았습니다.</p> : null}
              <EvidenceList items={dataCautions} />
              {!nativeTenx && detail.hasRichDetail && detail.summary ? <p className="selection-caution-note">{detail.summary.replace(/^최종 기준 통과;\s*단,\s*/, "유의 항목: ").replace(/경기민감도$/, "경기 변동에 따른 실적 변화")}</p> : null}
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
          <summary><span>점수 구성·데이터 출처</span><ChevronRight size={16} aria-hidden="true" /></summary>
          {scoreEvidence.length ? <div className="provenance-score"><h3>점수 구성</h3><EvidenceList items={scoreEvidence} /></div> : null}
          {nativeTenx ? <div className="provenance-score"><h3>상세 산정 근거</h3><EvidenceList items={visibleDrivers} /></div> : null}
          <p>{detail.hasRichDetail
            ? detail.detailProvenance
              ? "선정 당시 저장된 수치로 구성했습니다."
              : "선정 당시 저장된 수치로 구성했습니다."
            : "이 과거 실행은 순위·점수·가격·위험 플래그 범위에서만 보관됐습니다."}</p>
          <dl>
            <div><dt>실행 ID</dt><dd>{run?.run_id || recommendation.run_id || "—"}</dd></div>
            <div><dt>신호 ID</dt><dd>{recommendation.signal_id || "—"}</dd></div>
            <div><dt>보고 시각</dt><dd>{formatKst(run?.report_created_at)}</dd></div>
            <div><dt>소스 SHA</dt><dd>{run?.sha || run?.commit_sha || recommendation.source_sha || "—"}</dd></div>
            <div><dt>선정 가격 기준</dt><dd>{priceBasisLabel(recommendation.screening_price_basis) || (hasValue(recommendation.screening_price) ? "보관값" : "미수록")}{recommendation.screening_price_as_of ? ` · ${recommendation.screening_price_as_of}` : ""}</dd></div>
            <div><dt>최근 종가 기준</dt><dd>{priceBasisLabel(recommendation.current_price_basis) || "—"}{recommendation.current_price_as_of ? ` · ${recommendation.current_price_as_of}` : ""}</dd></div>
          </dl>
        </details>
      </article>
    );
  }

  return (
    <aside className={`detail-panel security-preview ${compact ? "is-compact" : ""}`} aria-label={`${recommendation.symbol} 미리보기`}>
      {onClose ? (
        <button type="button" className="detail-close" onClick={onClose} aria-label="상세 닫기" autoFocus><X size={20} /></button>
      ) : null}
      <div className="detail-heading">
        <h2>{recommendation.symbol}</h2>
        <p>{recommendation.company_name || "회사명 미수록"}</p>
      </div>
      <dl className="detail-metrics">
        <div><dt>전략 점수</dt><dd className="preview-number">{formatNumber(recommendation.score)}</dd></div>
        <div><dt>후보 상태</dt><dd className={verdictClass(recommendation.verdict)}>{verdictLabel(recommendation.verdict)}</dd></div>
        <div><dt>최근 종가</dt><dd className="preview-number">{displayCurrentPrice}{hasCurrentPrice ? <small className="metric-as-of">{recommendation.current_price_as_of} 기준</small> : null}</dd></div>
        {recommendation.sector ? <div><dt>섹터</dt><dd>{recommendation.sector}</dd></div> : null}
      </dl>
      <StockOpinion symbol={recommendation.symbol} opinion={opinion} compact />
      <section className="detail-summary">
        <h3>선정 근거</h3>
        <EvidenceList items={primaryEvidence} limit={2} />
      </section>
      <FactTape items={timingFacts} />
      {!detail.hasRichDetail ? <div className="archive-notice"><strong>과거 기록</strong><p>이 실행에는 상세 설명이 없어 보관된 수치와 위험 신호만 표시합니다.</p></div> : null}
      <RiskList risks={detail.risks} limit={3} />
      {dataCautions.length ? <div className="detail-data-caution"><EvidenceList items={dataCautions} /></div> : null}
      {onOpenFull ? (
        <button type="button" className="detail-open-full" onClick={onOpenFull}>
          전체 상세 보기 <ChevronRight size={17} aria-hidden="true" />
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
  const expectedSignals = strategy === "MLG" ? 10 : 5;
  const completeRuns = Number(selectedStatus?.complete_run_count ?? aggregate?.run_count ?? runSeries.length ?? 0);
  const strategyReturn = Number(aggregate?.equal_weight_return);
  const benchmarkReturn = Number(aggregate?.qqq_equal_weight_return);
  const excessReturn = Number(aggregate?.equal_weight_excess_return);
  const benchmarkWinCount = runSeries.filter((item) => Number(item.excess_return) > 0).length;
  const sourceLabel = source === "MIXED"
    ? "통합 실행 이력"
    : source === "VERIFIED"
      ? "공식 측정"
      : source === "RECONSTRUCTED"
        ? "과거 실행 역산"
        : "측정 대기";
  const sourceVariant = source === "VERIFIED" ? "green" : ["MIXED", "RECONSTRUCTED"].includes(source) ? "cyan" : "neutral";
  const entryBasisLabel = source === "MIXED"
    ? "각 실행의 공식 공개 또는 저장소 확정 이후 첫 정규장"
    : source === "VERIFIED"
      ? "공식 공개 이후 첫 정규장"
      : "저장소 확정 이후 첫 정규장(역산)";
  return (
    <section className="performance-panel performance-panel-v2" aria-labelledby="performance-title">
      <header className="performance-panel-header">
        <div>
          <h2 id="performance-title">{strategy} vs {benchmarkLabel}</h2>
        </div>
        {!aggregate ? <Badge variant={sourceVariant} label={sourceLabel} /> : null}
      <div className="performance-controls">
        <div>
          <SegmentedControl value={range} onChange={setRange} label="추천 후 보유 기간" size="md" layout="fill">
            {HORIZONS.map((item) => <SegmentedControlItem key={item} value={item} label={item.replace("D", "거래일")} />)}
          </SegmentedControl>
        </div>
      </div>
      </header>

      <div id={`performance-panel-${strategy}`} role="region" aria-live="polite">
        {aggregate ? (
          <>
            <section className="performance-result" aria-label={`${strategy} ${range} 비교 결과`}>
              <div className="performance-result-copy">
                <p><strong>{strategy} <span className={returnTone(strategyReturn)}>{formatPercent(strategyReturn)}</span></strong><span>vs</span><strong>{benchmarkLabel} <span className={returnTone(benchmarkReturn)}>{formatPercent(benchmarkReturn)}</span></strong></p>
                <h3 className={returnTone(excessReturn)}><BenchmarkComparisonCopy benchmarkLabel={benchmarkLabel} excessReturn={excessReturn} /></h3>
              </div>
              <dl className="performance-kpis">
                <div><dt>평균 수익률</dt><dd className={returnTone(strategyReturn)}>{formatPercent(strategyReturn)}</dd></div>
                <div><dt>{benchmarkLabel} 대비</dt><dd className={returnTone(excessReturn)}>{formatPercentPoints(excessReturn)}</dd></div>
                <div><dt>측정 완료</dt><dd>{completeRuns}회</dd></div>
                <div><dt>벤치마크 상회</dt><dd>{benchmarkWinCount} / {completeRuns}회</dd></div>
              </dl>
            </section>

            <ReturnComparisonChart points={runSeries} strategy={strategy} benchmark={benchmarkLabel} horizon={range} />

            <div className="performance-table-wrap">
              <table className="performance-run-table">
                <thead><tr><th>추천일</th><th>{strategy}</th><th>{benchmarkLabel}</th><th>{benchmarkLabel} 대비</th><th>관측 종목</th></tr></thead>
                <tbody>
                  {runSeries.map((item) => (
                    <tr key={`${item.run_id}:${item.report_date}`}>
                      <td data-label="추천일"><span>{item.report_date}</span></td>
                      <td data-label={strategy}>{formatPercent(item.strategy_return)}</td>
                      <td data-label={benchmarkLabel}>{formatPercent(item.qqq_return)}</td>
                      <td data-label={`${benchmarkLabel} 대비`} className={returnTone(item.excess_return)}>{formatPercentPoints(item.excess_return)}</td>
                      <td data-label="관측 종목">{item.signal_count} / {expectedSignals}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <details className="signals-details">
              <summary>{source === "MIXED" ? "통합" : source === "VERIFIED" ? "검증" : "역산"} 종목 {signals.length}건 <ChevronRight size={16} aria-hidden="true" /></summary>
              {signals.length ? (
                <div className="signals-table-wrap">
                  <table>
                    <thead><tr><th>종목</th><th>진입일</th><th>측정일</th><th>수익률</th><th>초과</th></tr></thead>
                    <tbody>{signals.map((item) => (
                      <tr key={`${item.run_id}:${item.signal_id}:${item.horizon}`}>
                        <th scope="row" data-label="종목">{item.symbol}</th><td data-label="진입일">{item.entry_session}</td><td data-label="측정일">{item.measurement_session}</td>
                        <td data-label="수익률">{formatPercent(item.signal_return)}</td><td data-label="초과">{formatPercentPoints(item.excess_return)}</td>
                      </tr>
                    ))}</tbody>
                  </table>
                </div>
              ) : null}
            </details>

            <details className="calculation-details">
              <summary>산정 방식 및 데이터 등급<ChevronRight size={16} aria-hidden="true"/></summary>
              <div>
                <p>추천별 보유 기간이 겹치고 같은 종목이 반복될 수 있어 각 측정은 독립적인 표본이 아닙니다. 표시한 평균은 실제 계좌의 누적수익률이 아닙니다.</p>
                <p>진입 기준은 {entryBasisLabel}입니다. 동일한 진입·측정 세션의 {benchmarkLabel}과 비교하며, 실행당 {expectedSignals}종목 전체가 갖춰진 경우만 동일가중 평균에 포함합니다. 수수료와 슬리피지는 반영하지 않습니다.</p>
                <dl>
                  <div><dt>현재 표시</dt><dd>{sourceLabel}</dd></div>
                  <div><dt>공식 성과 상태</dt><dd>{officialEvidence.level}</dd></div>
                  <div><dt>최신 측정일</dt><dd>{aggregate.measurement_session_max || "—"}</dd></div>
                  <div><dt>근거 코드</dt><dd>{source === "MIXED" ? "VERIFIED + REPOSITORY-BOUND" : source === "RECONSTRUCTED" ? "REPOSITORY-BOUND" : officialEvidence.reason}</dd></div>
                </dl>
              </div>
            </details>
          </>
        ) : (
          <div className="performance-empty">
            <strong>{strategy} {range.replace("D", "거래일")} {isHeld ? "성과의 데이터 검증이 필요합니다." : "측정이 완료된 추천이 아직 없습니다."}</strong>
            <p>{isHeld
              ? "가격 누락 또는 검증 보류 상태입니다. 단순한 기간 대기와 구분하여 확인해야 합니다."
              : `추천 이후 ${range.replace("D", "거래일")}이 지나고, ${expectedSignals}개 종목과 ${benchmarkLabel}의 가격이 모두 수집되면 표시됩니다.`}</p>
            {strategy === "TENX" ? <p>TENX2부터 측정하며 이전 엔진의 성과는 포함하지 않습니다.</p> : null}
            {selectedStatus?.reason_code ? <details className="performance-empty-details"><summary>자료 상태<ChevronRight size={16} aria-hidden="true"/></summary><small>{selectedStatus.reason_code}</small></details> : null}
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
          <p>GENERAL / {strategy}</p>
          {requestedRunMissing ? (
            <>
              <h1>요청한 실행을 찾을 수 없습니다.</h1>
              <span>이 실행 ID는 현재 보관 데이터에 없으므로 최신 목록으로 자동 변경하지 않았습니다.</span>
              <button type="button" className="route-back" onClick={onLatest}>최신 실행으로</button>
            </>
          ) : (
            <>
              <h1>공식 실행이 아직 없습니다.</h1>
              <span>엔진이 검증된 실행을 게시하면 추천 목록이 표시됩니다.</span>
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
              label="현재 실행 종목 필터"
              isLabelHidden
              value={query}
              onChange={setQuery}
              placeholder="티커 또는 회사명 검색"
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
              <span>{strategy}</span>
            </h1>
            <p className="strategy-descriptor">{STRATEGIES[strategy].label}</p>
          </div>
          <UpdateBadge date={currentRun.report_date || currentRun.report_created_at} />
        </div>
        {isHistorical ? (
          <div className="historical-banner" role="status">
            <span>과거 선정 결과 · {formatDate(currentRun.report_date || currentRun.report_created_at)}</span>
          </div>
        ) : null}
      </section>

      <div className="selection-content">
        <section className="table-panel" aria-labelledby="current-selection-title">
          <div className="section-heading-row table-heading">
            <h2 id="current-selection-title">{isHistorical ? "과거 실행 종목" : "현재 선정 종목"}</h2>
            {query ? <span className="row-hint" aria-live="polite">{recommendations.length} / {allRecommendations.length}개 일치</span> : null}
          </div>
          <RecommendationTable
            recommendations={recommendations}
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
            <button type="button" className="drawer-backdrop" aria-label="상세 닫기" onClick={closeTabletDrawer} />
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
      <OverviewBriefing runs={latestRuns} onOpenDetail={onOpenDetail} />
      <section className="overview-screening dashboard-panel" aria-labelledby="screening-changes-title">
      <header><h2 id="screening-changes-title">스크리닝 변화</h2></header>
      <section className="since-visit" aria-label="최근 실행 변화">
        <div className="visit-strategies">
          {latestRuns.map((item) => (
            <button type="button" className="visit-strategy" key={item.strategy} onClick={() => onStrategy(item.strategy)} disabled={!item.run}>
              <span className="visit-strategy-heading">
                <strong>{item.strategy}</strong><span>{STRATEGIES[item.strategy].label}</span>
                <ChevronRight size={16} aria-hidden="true" />
                {item.run ? <UpdateBadge date={item.run.report_date || item.run.report_created_at} /> : null}
              </span>
              {!item.run || item.isBaseline ? (
                <dl className="visit-changes"><div><dt>비교 기준</dt><dd>{item.run ? "첫 기록 · 이전 실행 없음" : "공식 실행 없음"}</dd></div></dl>
              ) : <dl className="visit-changes">
                <div><dt>새 진입</dt><dd className={`is-added${item.added.length ? " has-change" : ""}`}>{item.added.length ? `+ ${item.added.join(" · ")}` : "없음"}</dd></div>
                <div><dt>제외</dt><dd className={`is-removed${item.removed.length ? " has-change" : ""}`}>{item.removed.length ? `− ${item.removed.join(" · ")}` : "없음"}</dd></div>
                <div><dt>유지 / 순위</dt><dd>{item.retained.length} · ↑{item.rankUp} ↓{item.rankDown}</dd></div>
              </dl>}
            </button>
          ))}
        </div>
        <SectionFooter onClick={onHistory}>전체 실행 기록</SectionFooter>
      </section>

      </section>
      <div className="overview-working-grid">
        <section className="latest-selection-mini dashboard-panel">
          <header><h2>최신 상위 종목</h2></header>
          <div className="mini-strategy-grid">
            {latestRuns.map((item) => (
              <section className="mini-strategy-card" key={item.strategy} aria-label={`${item.strategy} 상위 종목`}>
                <header>
                  <div><strong>{item.strategy}</strong><span>{STRATEGIES[item.strategy].label}</span></div>
                  <button type="button" onClick={() => onStrategy(item.strategy)}>전체 보기 <ChevronRight size={14} /></button>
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
                <section className="backcast-performance-item" key={strategy} aria-label={`${strategy} 20일 성과`}>
                  {aggregate ? (
                    <>
                      <p className="backcast-comparison-line">
                        <strong>{aggregate.strategy} {String(aggregate.horizon).toUpperCase()} <span className={returnTone(aggregate.equal_weight_return)}>{formatPercent(aggregate.equal_weight_return)}</span></strong>
                        <span>vs</span>
                        <strong>{benchmarkLabel} <span className={returnTone(aggregate.qqq_equal_weight_return)}>{formatPercent(aggregate.qqq_equal_weight_return)}</span></strong>
                      </p>
                      <p className={`backcast-outcome market-insight ${returnTone(aggregate.equal_weight_excess_return)}`}>
                        <BenchmarkComparisonCopy benchmarkLabel={benchmarkLabel} excessReturn={aggregate.equal_weight_excess_return} />
                      </p>
                      <span className="backcast-meta">최근 {aggregate.run_count}회 측정 · 최대 {PERFORMANCE_RUN_LIMIT}회 · 벤치마크 상회 {cell.runSeries.filter((item) => Number(item.excess_return) > 0).length}/{aggregate.run_count}회</span>
                    </>
                  ) : (
                    <>
                      <p className="backcast-comparison-line"><strong>{strategy} 20D</strong></p>
                      <p className="backcast-pending">선정 종목 전체의 20거래일 수익률이 모이면 표시됩니다.</p>
                    </>
                  )}
                </section>
                );
              })}
            </div>
          </div>
          <SectionFooter onClick={() => onPerformance("MLG")}>성과 자세히</SectionFooter>
        </section>
      </div>
    </section>
  );
}

function ChangeSummary({ summary }) {
  if (!summary || summary.isBaseline) return <span className="history-change is-baseline">기준 실행</span>;
  return (
    <span className="history-change" aria-label={`신규 ${summary.added.length}, 제외 ${summary.removed.length}, 유지 ${summary.retained.length}`}>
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
      <h1 className="sr-only">실행 기록</h1>
      <div className="history-controls">
        <div className="history-strategy-control"><StrategyModeControl strategy={filter} onChange={setFilter} label="엔진 필터" includeAll /></div>
        <TextInput
          label="실행 기록 검색"
          isLabelHidden
          value={historyQuery}
          onChange={setHistoryQuery}
          placeholder="티커·회사명·날짜 검색"
          startIcon={<Search size={16} />}
          hasClear
          width="100%"
          size="md"
        />
        <p className="history-result-count sr-only" aria-live="polite">{historyQuery.trim() ? "검색 결과" : "전체"} {filteredRuns.length}건</p>
      </div>
      <div className="history-column-head" aria-hidden="true">
        <span>전략</span>
        <span>실행일</span>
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
              <span className="history-engine">{run.strategy}</span>
              <span className="history-date">{formatDate(run.report_date || run.report_created_at)} {isLatest ? <b>최신</b> : null}</span>
              <span className="history-id">{picks.length}종목</span>
              <span className="history-symbols">
                {matches.length ? matches.map((item) => (
                  <span className="history-match" key={item.symbol}><strong>{item.symbol}</strong><span>{item.status === "EXIT" ? "이 실행에서 제외" : `${item.currentRank}위 선정`}</span></span>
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
        {!filteredRuns.length ? <div className="empty-list">일치하는 기록이 없습니다. 티커 또는 회사명을 확인하거나 검색어를 지워보세요.</div> : null}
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
    mlg: "MLG 스크리닝 로직",
    tenx: "TENX 스크리닝 로직",
    performance: `${benchmarkLabel} 수익률 산정`,
    operations: "자동 업데이트와 운영",
  }[section];

  return (
    <section className="secondary-view methodology-view">
      <header>
        <h1>선정 기준과 성과 계산</h1>
      </header>

      <div className="method-tabs">
        <TabList value={section} onChange={onSection} size="lg" layout="fill" hasDivider aria-label="방법론 항목">
          <Tab value="mlg" label="MLG 로직" />
          <Tab value="tenx" label="TENX 로직" />
          <Tab value="performance" label="수익률 산정" />
          <Tab value="operations" label="시스템 운영" />
        </TabList>
      </div>

      <div className="method-panel" role="region" aria-label={activeTitle}>
        {section === "mlg" ? (
          <>
            <section className="method-hero-card">
              <div><p>MLG</p><h2>중대형 성장주 Top 10</h2><span>실적 이력·현금흐름·애널리스트 커버리지가 갖춰진 미국 중대형 성장주를 찾습니다.</span></div>
              <dl><div><dt>시가총액</dt><dd>$10B 이상</dd></div><div><dt>평가 초점</dt><dd>실적·재무·가격</dd></div><div><dt>선정 종목</dt><dd>상위 10종목</dd></div></dl>
            </section>
            <div className="method-content-grid">
              <section className="method-card is-wide">
                <h3>선별 흐름</h3>
                <ol className="method-steps">
                  <li><b>1</b><div><strong>투자대상 확인</strong><span>미국 보통주 중 시총 $5B 이상, 주가 $5 이상, 평균 거래량 20만주 이상에서 후보를 찾습니다.</span></div></li>
                  <li><b>2</b><div><strong>성장성과 재무 확인</strong><span>매출·EPS 성장, 현금흐름, 부채와 실적 전망을 검토합니다.</span></div></li>
                  <li><b>3</b><div><strong>필수 조건 검증</strong><span>시총 $10B 이상과 성장·재무 기준을 충족하는지 확인합니다.</span></div></li>
                  <li><b>4</b><div><strong>상위 10종목 선정</strong><span>조건을 통과한 후보를 최종 점수순으로 정렬합니다.</span></div></li>
                </ol>
              </section>
              <section className="method-card">
                <h3>평가 기준</h3>
                <ul className="method-checks">
                  <li><span>FCF</span><strong>양수</strong></li>
                  <li><span>Rule of 40</span><strong>30% 이상</strong></li>
                  <li><span>매출 성장</span><strong>10% 이상</strong></li>
                  <li><span>EPS 성장</span><strong>20% 이상</strong></li>
                  <li><span>3년 매출 CAGR</span><strong>11% 이상</strong></li>
                  <li><span>전망·부채·SEC</span><strong>무결성 통과</strong></li>
                </ul>
              </section>
              <section className="method-card">
                <h3>점수 구성 · 100점</h3>
                <dl className="method-weights">
                  <div><dt>코어 성장 적합도</dt><dd>20</dd></div><div><dt>EPS 전망</dt><dd>18</dd></div><div><dt>밸류에이션</dt><dd>17</dd></div>
                  <div><dt>매출 전망</dt><dd>15</dd></div><div><dt>해자</dt><dd>10</dd></div><div><dt>애널리스트 신호</dt><dd>8</dd></div>
                  <div><dt>이벤트 품질</dt><dd>6</dd></div><div><dt>부채 품질</dt><dd>4</dd></div><div><dt>컨센서스</dt><dd>2</dd></div>
                </dl>
              </section>
            </div>
            <div className="method-note"><Badge variant="green" label="핵심 후보" /><Badge variant="yellow" label="관찰 후보" /><span>두 라벨은 결과 해석용입니다. 포트폴리오 라벨이나 진입 타이밍 지표가 공식 순위를 다시 매기지는 않습니다.</span></div>
          </>
        ) : null}

        {section === "tenx" ? (
          <>
            <section className="method-hero-card">
              <div><p>TENX</p><h2>중소형 초고속 성장주 Top5</h2><span>성장 전망·현재 가격·영업현금 품질을 함께 평가합니다.</span></div>
              <dl><div><dt>시가총액</dt><dd>$2B–50B</dd></div><div><dt>평가 초점</dt><dd>성장·가격·현금</dd></div><div><dt>선정 종목</dt><dd>상위 5종목</dd></div></dl>
            </section>
            <div className="method-content-grid">
              <section className="method-card is-wide">
                <h3>선별 흐름</h3>
                <ol className="method-steps">
                  <li><b>1</b><div><strong>투자대상 확인</strong><span>미국 보통주 · 시총 $2B–50B · 거래 조건 확인</span></div></li>
                  <li><b>2</b><div><strong>동반 성장 확인</strong><span>매출·매출총이익 연평균 20% 이상, 최근 10% 이상</span></div></li>
                  <li><b>3</b><div><strong>성장·가격·현금 평가</strong><span>두 연도 매출 전망과 가격 부담, 조정 영업현금 평가</span></div></li>
                  <li><b>4</b><div><strong>상위 5종목 선정</strong><span>조건을 통과한 후보를 최종 점수순으로 정렬합니다.</span></div></li>
                </ol>
              </section>
              <section className="method-card">
                <h3>평가 기준</h3>
                <ul className="method-bullets">
                  <li>성장 이력: 최근 최대 2년 연평균 + 최신 전년 대비</li>
                  <li>성장 전망: 애널리스트 매출 예상</li>
                  <li>현금 품질: 운전자본·주식보상을 조정한 영업현금에서 CAPEX 차감</li>
                  <li>투자대상: ADR·리츠 및 지정 제외 업종 제외</li>
                </ul>
              </section>
              <section className="method-card">
                <h3>점수 구성 · 100점</h3>
                <dl className="method-weights">
                  <div><dt>성장 기여</dt><dd>최대 42점</dd></div><div><dt>가격 기여</dt><dd>최대 33점</dd></div>
                  <div><dt>현금 기여</dt><dd>최대 25점</dd></div>
                </dl>
                <details className="method-formula-details">
                  <summary>배점 산정식 보기<ChevronRight size={16} aria-hidden="true"/></summary>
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
              <div><p>PERFORMANCE</p><h2>{benchmarkLabel}과 같은 거래일로 비교</h2><span>추천 종목과 벤치마크에 동일한 진입·측정 세션을 적용해 20·60·120거래일 성과를 계산합니다.</span></div>
              <dl><div><dt>진입</dt><dd>첫 정규장 시가</dd></div><div><dt>관측</dt><dd>20D · 60D · 120D</dd></div><div><dt>집계</dt><dd>동일가중</dd></div></dl>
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
                  <li>MLG 10종목·TENX 5종목 전체가 있는 실행만 평균</li>
                  <li>완전한 실행 수익률끼리 다시 단순평균</li>
                  <li>초과수익이 양수인 실행 비율을 {benchmarkLabel} 우위로 표시</li>
                </ol>
              </section>
              <section className="method-card">
                <h3>숫자에 포함되는 조건</h3>
                <ul className="method-bullets">
                  <li>정기 실행으로 확정된 추천</li>
                  <li>종목과 {benchmarkLabel}의 진입·관측 세션 일치</li>
                  <li>유효한 가격과 동일한 거래일 확인</li>
                  <li>가격이 누락되거나 관측 기간이 끝나지 않은 결과는 제외</li>
                </ul>
              </section>
            </div>
            <p className="method-note">같은 종목이 여러 실행에서 반복 추천되면 실행별 별도 신호로 계산합니다. 거래비용과 슬리피지는 현재 산식에 포함하지 않습니다.</p>
          </>
        ) : null}

        {section === "operations" ? (
          <>
            <section className="method-hero-card">
              <div><p>UPDATES</p><h2>주 2회 종목 선정</h2><span>아래 시각에 분석을 시작합니다. 검증과 게시가 끝나면 화면에 반영됩니다. 모든 시각은 한국 기준입니다.</span></div>
              <dl><div><dt>MLG</dt><dd>수·토 09:00</dd></div><div><dt>TENX</dt><dd>화·금 09:00</dd></div><div><dt>가격 갱신</dt><dd>화–토 07:30</dd></div></dl>
            </section>
            <div className="method-content-grid">
              <section className="method-card">
                <h3>결과가 반영되는 시점</h3>
                <p>각 엔진의 검증을 통과한 결과만 발송하고 게시합니다. 화면에서 점수를 다시 계산하거나 순위를 바꾸지 않습니다.</p>
                <p>수익률은 선정 종목과 {benchmarkLabel}의 같은 거래일 가격이 모두 확보된 뒤 표시합니다.</p>
              </section>
              <section className="method-card">
                <h3>업데이트가 늦어질 때</h3>
                <ul className="method-bullets">
                  <li>분석이나 데이터 검증에 실패하면 마지막 정상 결과를 유지합니다.</li>
                  <li>종목 선정일과 최근 종가의 기준일을 각각 확인하세요.</li>
                </ul>
              </section>
            </div>
          </>
        ) : null}
      </div>

      <details className="method-data-grades">
        <summary>데이터 등급과 표시 원칙<ChevronRight size={16} aria-hidden="true"/></summary>
        <dl>
          <div><dt>공식 측정</dt><dd>실제 발송 또는 전달 결정 뒤 기록된 공개시각을 기준으로 계산합니다.</dd></div>
          <div><dt>과거 실행 역산</dt><dd>기록이 저장소에 확정된 이후 첫 정규장을 진입 시점으로 사용합니다.</dd></div>
          <div><dt>측정 대기</dt><dd>필요한 거래일이나 완전한 종목 집합이 아직 갖춰지지 않은 기간입니다.</dd></div>
          <div><dt>TENX 과거 이력</dt><dd>이전 엔진의 결과도 당시 기록 그대로 남습니다. 과거 전체 성과를 현재 V3.8의 실적으로 해석하지 않습니다.</dd></div>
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
        <h1>상세 기록을 찾을 수 없습니다.</h1>
        <span>URL의 실행 ID 또는 종목이 현재 보관 데이터에 없습니다.</span>
        <button type="button" className="route-back" onClick={onBack}><ArrowLeft size={17} /> 목록으로</button>
      </section>
    );
  }

  return (
    <section className="full-detail-view">
      <header className="full-detail-header">
        <button type="button" className="route-back" onClick={onBack}><ArrowLeft size={17} /> 목록으로</button>
        <div>
          <p>{route.strategy} · {STRATEGIES[route.strategy].label}</p>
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
      document.title = routeDocumentTitle(route);
      if (changedOnlyMethodologySection) return;
      window.scrollTo({ top: 0, left: 0, behavior: "auto" });
      mainRef.current?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [route, routeKey]);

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
  const [envelopeError, setEnvelopeError] = useState("");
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
        return response.json();
      })
      .then(setEnvelope)
      .catch((error) => {
        if (error.name !== "AbortError") setEnvelopeError("암호화된 스크리너 데이터를 불러오지 못했습니다.");
      });
    return () => controller.abort();
  }, []);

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
        <UnlockScreen envelope={envelope} envelopeError={envelopeError} onUnlock={unlock} />
      )}
    </Theme>
  );
}

