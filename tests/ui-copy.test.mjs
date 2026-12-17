import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const appSource = await readFile(new URL("../src/App.jsx", import.meta.url), "utf8");
const stylesSource = await readFile(new URL("../src/styles/terminal-v2.css", import.meta.url), "utf8");
const errorBoundarySource = await readFile(new URL("../src/components/AppErrorBoundary.jsx", import.meta.url), "utf8");
const indexSource = await readFile(new URL("../index.html", import.meta.url), "utf8");

test("ships install icons with valid sizes and subdirectory-safe paths", async () => {
  assert.match(indexSource, /rel="icon" href="\.\/favicon\.ico"/);
  assert.match(indexSource, /rel="apple-touch-icon" href="\.\/icons\/screener-180\.png"/);
  assert.match(indexSource, /rel="manifest" href="\.\/manifest\.webmanifest"/);
  const manifest = JSON.parse(await readFile(new URL("../public/manifest.webmanifest", import.meta.url), "utf8"));
  assert.equal(manifest.name, "General Screener");
  assert.equal(manifest.short_name, "General Screener");
  assert.equal(manifest.description, "APEX와 TENX 종목 스크리닝");
  const productBackground = /--gs-bg:\s*(#[a-f0-9]+)/i.exec(stylesSource)[1];
  assert.equal(manifest.background_color, productBackground);
  assert.equal(manifest.theme_color, productBackground);
  assert.ok(indexSource.includes(`name="theme-color" content="${productBackground}"`));
  assert.match(indexSource, /apple-mobile-web-app-title" content="General Screener"/);
  assert.equal(manifest.scope, "./");
  assert.equal(manifest.start_url, "./#/overview");
  assert.ok(manifest.icons.some(icon => icon.purpose === "maskable"));
  for (const icon of [...manifest.icons, {src:"./icons/screener-180.png",sizes:"180x180"}, {src:"./icons/screener-32.png",sizes:"32x32"}]) {
    assert.ok(icon.src.startsWith("./icons/"));
    const bytes = await readFile(new URL(`../public/${icon.src}`, import.meta.url));
    assert.equal(bytes.subarray(1,4).toString(), "PNG");
    assert.equal(`${bytes.readUInt32BE(16)}x${bytes.readUInt32BE(20)}`, icon.sizes);
  }
});

test("font assets are real WOFF2 files inside the app instead of linked dependency paths", async () => {
  const css = await readFile(new URL("../src/fonts.css", import.meta.url), "utf8");
  const urls = [...css.matchAll(/url\("([^"]+)"\)/g)].map(match => match[1]);
  assert.equal(urls.length, 7);
  for (const path of urls) {
    assert.ok(path.startsWith("./assets/fonts/"));
    const bytes = await readFile(new URL(`../src/${path}`, import.meta.url));
    assert.equal(bytes.subarray(0,4).toString(), "wOF2");
  }
});

test("keeps the Korean lock copy and explicit average excess-return copy", () => {
  assert.match(appSource, /label="비밀번호"/);
  assert.match(appSource, /placeholder="\*\*\*\*\*\*\*\*"/);
  assert.doesNotMatch(appSource, /ENCRYPTED STATIC VAULT/);
  assert.match(appSource, /className="benchmark-copy-value"/);
  assert.match(appSource, /대비 평균/);
  assert.match(appSource, /"앞섰습니다" : "뒤처졌습니다"/);
  assert.doesNotMatch(appSource, /label="최근 완료"|label="성과 집계 범위"/);
  assert.doesNotMatch(appSource, /className="benchmark-copy-desktop"/);
  assert.doesNotMatch(appSource, /`\+\$\{\(value \* 100\)\.toFixed\(2\)\}%`/);
  assert.match(stylesSource, /\.benchmark-copy-value \{\s*font-weight: 700;/);
  assert.match(stylesSource, /\.benchmark-copy-prefix,\s*\.benchmark-copy-status \{\s*font-weight: 400;/);
  assert.match(stylesSource, /\.benchmark-copy-result \{\s*white-space: nowrap;/);
  assert.match(stylesSource, /@media \(min-width: 1181px\)/);
});

test("colors only actual mobile overview entries and removals", () => {
  assert.match(appSource, /className=\{`is-added\$\{item\.added\.length \? " has-change" : ""\}`\}/);
  assert.match(appSource, /className=\{`is-removed\$\{item\.removed\.length \? " has-change" : ""\}`\}/);
  assert.match(stylesSource, /\.visit-changes dd\.is-added\.has-change/);
  assert.match(stylesSource, /\.visit-changes dd\.is-removed\.has-change/);
});

test("overview uses official run transitions, never browser visit state", () => {
  const overview = appSource.slice(appSource.indexOf("function OverviewView("), appSource.indexOf("function HistoryView("));
  assert.match(overview, /getIndexedRunChanges\(index, strategy, run\?\.run_id\)/);
  assert.match(overview, /item\.status === "RETAINED"/);
  assert.match(overview, /item\.rankDelta > 0/);
  assert.match(overview, /item\.rankDelta < 0/);
  assert.doesNotMatch(overview, /직전 보고 대비/);
  assert.doesNotMatch(appSource, /LAST_SEEN_STORAGE_KEY|markStrategyRead|loadLastSeenRuns|seenIndex/);
});

test("uses Korean candidate labels and long-horizon performance tabs", () => {
  assert.match(appSource, /return "핵심 후보"/);
  assert.match(appSource, /return "관찰 후보"/);
  assert.match(appSource, /return "예비 후보"/);
  assert.match(appSource, /\["20D", "60D", "120D"\]/);
  assert.match(appSource, /<dt>전략 점수<\/dt>/);
  assert.match(appSource, /<dt>후보 유형<\/dt>/);
});

test("does not show a latest-result link on historical screener runs", () => {
  const selectionView = appSource.slice(appSource.indexOf("function SelectionView("), appSource.indexOf("function OverviewView("));
  const bannerStart = selectionView.indexOf('className="historical-banner"');
  const bannerEnd = selectionView.indexOf("</div>", bannerStart);
  assert.ok(bannerStart >= 0 && bannerEnd > bannerStart);
  const historicalBanner = selectionView.slice(bannerStart, bannerEnd);
  assert.match(historicalBanner, /이전 선정/);
  assert.doesNotMatch(historicalBanner, /최신 선정 보기|onClick=\{onLatest\}/);
  assert.match(
    appSource,
    /function navigateItem\(id\) \{[\s\S]*?if \(id === "screener"\) \{[\s\S]*?selectStrategy\(latestStrategyRun \? strategy : available \|\| strategy\);\s*return;/,
  );
});

test("offers a recoverable render-error state without exposing internals", () => {
  assert.match(appSource, /<AppErrorBoundary/);
  assert.match(errorBoundarySource, /다시 시도/);
  assert.match(errorBoundarySource, /잠금 화면으로/);
  assert.doesNotMatch(errorBoundarySource, /error\.message/);
});

test("keeps reconstructed entry timing and removes noisy overview annotations", () => {
  assert.match(appSource, /기록을 확정한 뒤 처음 열린 정규장/);
  assert.match(appSource, /formatPercentPoints\(item\.excess_return\)/);
  assert.match(appSource, /스크리너 성과/);
  assert.match(appSource, /<UpdateBadge date=\{item.run.report_date \|\| kstDateKey\(item.run.report_created_at\)\}/);
  assert.doesNotMatch(appSource, /우측은 점수/);
});

test("shows matching unified MLG and TENX 20-day performance summaries on overview", () => {
  assert.match(appSource, /const performancePreviews = Object\.keys\(STRATEGIES\)\.map/);
  assert.match(appSource, /getUnifiedPerformanceCell\(/);
  assert.match(appSource, /payload\.performance_backcast/);
  assert.match(appSource, /"20D"/);
  assert.match(appSource, /className="backcast-performance-list"/);
  assert.match(appSource, /key=\{strategy\}/);
  assert.match(stylesSource, /\.backcast-performance-item \+ \.backcast-performance-item/);
});

test("uses concise Korean history, transition, and TENX method copy", () => {
  assert.match(appSource, /<h1 className="sr-only">선정 기록<\/h1>/);
  assert.match(appSource, /return "새로 선정"/);
  assert.match(appSource, /return "다시 선정"/);
  assert.match(appSource, /투자 대상 확인/);
  assert.match(appSource, /동반 성장 확인/);
  assert.match(appSource, /상위 종목 5개 선정/);
  assert.match(appSource, /20억~500억 달러/);
  assert.match(appSource, /42GV \+ 33GY \+ 25GCV/);
  assert.match(appSource, /점수 계산식/);
  assert.match(appSource, /중소형 초고속 성장주 Top 5/);
  assert.match(appSource, /if \(normalized === "RELATIVE_TOP5"\) return "is-investable"/);
  assert.doesNotMatch(appSource, /상위 관찰 후보|점수를 읽는 법|이 순위가 말하지 않는 것|서로 독립된 배점이 아닙니다/);
  assert.match(appSource, /점수 계산 방식 변경/);
  assert.doesNotMatch(appSource, /Core v3\.1|path gap|약 45개|\$0\.25B–40B/);
  assert.match(appSource, /APEX와 TENX가 확인한 선정 결과/);
  assert.match(appSource, /같은 점수와 순위로 표시합니다/);
  assert.match(appSource, /이전 엔진의 선정 기록은 당시 기준으로 보관합니다/);
  assert.doesNotMatch(
    appSource,
    /데이터·신호·보고서 품질 검증을 통과한 공식 실행만 Telegram/,
  );
  assert.doesNotMatch(appSource, /SEC가 없거나 직접 비교할 수 없고 유효한 연간 대체값/);
  assert.doesNotMatch(appSource, /Focused growth universe/);
  assert.doesNotMatch(appSource, /tenx_final_score/);
});

test("isolates the desktop workstation layout from the reviewed mobile views", () => {
  assert.match(appSource, /className=\{`app-shell view-\$\{route\.view\}`\}/);
  assert.doesNotMatch(appSource, /className="overview-history-link"/);
  assert.match(appSource, /className="history-column-head"/);
  assert.match(stylesSource, /Desktop workstation recomposition/);
  assert.match(stylesSource, /\.overview-history-link,\s*\.history-column-head \{\s*display: none;/);
  assert.match(stylesSource, /grid-template-columns: minmax\(0, 1fr\) clamp\(320px, 26vw, 360px\);/);
  assert.match(stylesSource, /@media \(min-width: 1181px\) and \(max-width: 1399px\)/);
});

test("keeps desktop chrome compact and aligns the screener inspector grid", () => {
  assert.doesNotMatch(appSource, /Radar Update|Screener Update/);
  assert.doesNotMatch(appSource, /LAST SYNC/);
  assert.match(stylesSource, /--sidebar-width: 208px;/);
  assert.match(stylesSource, /\.top-search input \{\s*font-size: 13px !important;/);
  assert.match(stylesSource, /--selection-heading-rail: 38px;/);
  assert.match(stylesSource, /--selection-filter-rail: 40px;/);
  assert.match(stylesSource, /min-height: calc\(var\(--selection-heading-rail\) \+ var\(--selection-filter-rail\) \+ var\(--selection-column-rail\)\);/);
  assert.match(stylesSource, /grid-auto-rows: minmax\(72px, auto\);/);
});
