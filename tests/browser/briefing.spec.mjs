import {test,expect} from '@playwright/test';
import { createCipheriv, createHash, pbkdf2Sync, randomBytes } from 'node:crypto';
import {encryptEnvelope} from '../../src/crypto/envelope.js';
const password='TEST_ONLY_BRIEFING';
const event={id:'contract-1',symbol:'TEST',published_at:'2026-11-06 10:00:00',publication_time:{basis:'fmp_publishedDate_timezone_unspecified',precision:'local_datetime_timezone_unknown',timezone:null,offset_enclosure_hours:24,earliest_utc:'2026-11-05T10:00:00Z',latest_utc:'2026-11-07T10:00:00Z'},source_url:'https://example.com/filing',quote:'TEST_ONLY disclosed contract',reason:'확정된 계약이 주요 사업에 기여합니다. 실제 매출은 다음 실적에서 확인합니다. 세부 조건은 공시를 참고합니다.'};
const payload=await encryptEnvelope({contract_version:'general_screener_v2',generated_at:'2026-11-07T10:01:00Z',benchmark:'QQQ',evidence_status:'HOLD: PRICE_OBSERVATION_ARCHIVE_PENDING',runs:[{strategy:'TENX',run_id:'qa-1',report_created_at:'2026-11-07T10:01:00Z'}],recommendations:[{strategy:'TENX',run_id:'qa-1',symbol:'TEST',recommendation_rank:1,score:59,screening_price:100,current_price:101,current_price_as_of:'2026-11-06',risk_flags:'event_risk_status=available',quantitative_score:59,qualitative_adjustment:2,adjusted_score:61,ranking_basis:'quantitative_score',qualitative:{status:'evaluated',collection_scope:'fmp_stock_news_first_page',scope_label:'UNTRUSTED_SCOPE_LABEL',collection_summary:{raw_count:5,admitted_count:2,excluded_count:2,pagination_may_continue:true},q:2,event,data_as_of:'2026-11-07T10:00:00Z',analyzed_at:'2026-11-07T10:01:00Z'}}],performance:{aggregates:[],signals:[]}},password);

async function expectStockGrid(page) {
 const starts = await page.evaluate(() => [
   '.dossier-hero h1', '.stock-opinion h2', '.stock-opinion p',
   '.dossier-evidence > summary', '.dossier-v2 > .dossier-grid h2',
 ].map(selector => {
   const text = document.createRange();
   text.selectNodeContents(document.querySelector(selector).firstChild);
   return text.getBoundingClientRect().left;
 }));
 expect(starts).toEqual(starts.map(() => starts[0]));
 await expect(page.locator('.dossier-hero .ai-badge')).toHaveCount(0);
 const tableGrid = await page.evaluate(() => [
  '.dossier-v2 > .dossier-grid h2', '.symbol-timeline-table thead th:first-child',
  '.symbol-timeline-table tbody tr:first-child td:first-child',
 ].map(selector => {
  const text = document.createRange();
  text.selectNodeContents(document.querySelector(selector).firstChild);
  return text.getBoundingClientRect().left;
 }));
 expect(tableGrid).toEqual(tableGrid.map(() => tableGrid[0]));
 await expect(page.locator('.symbol-timeline-table tbody tr:first-child td:nth-child(5)')).toHaveCSS('text-align', 'right');
}

async function openStockEvidence(page, symbol) {
  await expect(page.getByRole('region', {name: `${symbol} 종목 해설`})).toBeVisible();
  const evidence = page.locator('.dossier-evidence');
  const disclosure = evidence.locator(':scope > summary');
  if (await evidence.getAttribute('open') === null) await disclosure.click();
  const panel = page.getByRole('region', {name: `${symbol} 사업 소식과 점수 반영`});
  await expect(panel).toBeVisible();
  return panel;
}

async function stylesOf(locator, properties) {
  return locator.evaluate((node, keys) => keys.map(key => getComputedStyle(node)[key]), properties);
}

test('briefing detail, disclosure, navigation and lock preserve scores',async({page},testInfo)=>{
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/data/payload.enc.json*',r=>r.fulfill({json:payload}));
 for(const file of ['radar-observation.json','market-radar.enc.json','radar-seasonality.enc.json','radar-news.enc.json'])await page.route(`**/data/${file}*`,r=>r.fulfill({status:404}));
 await page.goto('/#/detail/TENX/qa-1/TEST');await page.locator('input[type=password]').fill(password);await page.locator('button[type=submit]').click();
 const opinion=page.getByRole('region',{name:'TEST 종목 해설'});
 await expect(opinion.getByText('AI',{exact:true})).toHaveCount(0);
 await expect(opinion).toContainText('이 회차에는 종목 해설이 없습니다.');
 await expect(page.locator('.dossier-evidence .stock-briefing')).toBeHidden();
 await expectStockGrid(page);
 const panel=await openStockEvidence(page,'TEST');await expect(panel).toContainText('기존 점수');await expect(panel).toContainText('59');await expect(panel).toContainText('61');await expect(panel).toContainText('이번 순위는 기존 점수를 사용했고');
 await expect(panel.getByText('AI',{exact:true})).toHaveAttribute('data-available','true');
 await expect(panel.locator('.analysis-lead')).toHaveText('확정된 계약이 주요 사업에 기여합니다. 실제 매출은 다음 실적에서 확인합니다.');
 await expect(panel.locator('.briefing-scores')).toBeHidden();
 await panel.getByText('점수와 출처',{exact:true}).click();
 await expect(panel.getByText(/세부 조건은 공시를 참고합니다/)).toBeVisible();
 await expect(panel).toContainText('FMP 뉴스 첫 페이지에서 기준 시각에 맞는 소식을 살펴봤습니다.');await expect(panel).not.toContainText('UNTRUSTED_SCOPE_LABEL');
 const source=panel.locator('.briefing-stock-event details');
 await panel.getByText('출처와 시각',{exact:true}).click();await expect(source).toContainText('2026-11-06 10:00:00 · 시간대 기록 없음');await expect(source).not.toContainText('KST');await expect(panel).toContainText('수집 5건 · 검토한 소식 2건 · 제외 2건 · 다음 페이지 후보가 더 있을 수 있음');await expect(panel.getByRole('link',{name:'원문'})).toHaveAttribute('href','https://example.com/filing');
 await panel.getByText('출처와 시각',{exact:true}).click();await expect(source).not.toHaveAttribute('open','');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await panel.screenshot({path:testInfo.outputPath('briefing-detail.png')});
 await page.evaluate(()=>location.hash='#/overview');
 await expect(page.getByRole('heading',{name:'지난 회차와 달라진 종목'})).toBeVisible();
 await expect(page.getByRole('region',{name:'종목별 사업 소식'})).toHaveCount(0);
 await page.goBack();await openStockEvidence(page,'TEST');
 if (page.viewportSize().width >= 1181) {
  await page.evaluate(() => { location.hash = '#/selection/TENX'; });
  const inspector = page.locator('.desktop-detail .detail-panel');
  await expect(inspector.getByRole('region', {name: 'TEST 종목 해설'})).toBeVisible();
  const starts = await inspector.evaluate(node => [
   '.detail-heading h2', '.stock-opinion h3', '.stock-opinion p', '.detail-summary h3',
  ].map(selector => node.querySelector(selector).getBoundingClientRect().left));
  expect(starts).toEqual(starts.map(() => starts[0]));
 }
 await page.locator('button[aria-label="스크리너 잠금"]:visible').first().click();await expect(page.locator('input[type=password]')).toBeVisible();await expect(panel).toHaveCount(0);expect(errors).toEqual([]);
});

function dailyPayload(now, reason) {
  const at = offset => new Date(now + offset).toISOString();
  const run = { strategy: 'TENX', run_id: 'qa-daily', report_created_at: at(-120_000) };
  const ready = !reason;
  const report = {
    schema_version: 'general_screener_run_briefing_v1',
    status: ready ? 'generated' : 'fallback',
    reason: reason || 'provider_completed',
    source_sha256: 'a'.repeat(64),
    data_as_of: at(-20_000),
    generated_at: at(-10_000),
    run_identities: [{
      strategy: run.strategy, run_id: run.run_id, as_of: run.report_created_at,
      valid_until: at(120_000), trading_date: run.report_created_at.slice(0, 10),
      origin_kind: 'published_screening', quality: 'observed',
    }],
    evidence: [{
      id: 'e1', strategy: 'TENX', symbol: 'TEST', text: '공시에서 확인한 계약 근거',
      published_at: run.report_created_at, url: 'https://example.com/filing',
    }],
    action: {
      stance: ready ? 'watch' : 'wait',
      symbol: ready ? 'TEST' : null,
      headline: 'TEST를 먼저 살펴보세요',
      rationale: '장기금리 상승이 성장주에 부담을 줍니다.\n\nTEST는 새 공급 계약이 강점입니다.',
      watch_trigger: '다음 실적에서 계약 매출을 확인합니다.',
      reversal_trigger: '계약이 취소되면 우선순위를 다시 봅니다.',
      evidence_ids: ['e1'],
    },
  };
  if (ready) Object.assign(report, { model: 'gpt-6-luna', request_hash: 'b'.repeat(64) });
  return {
    contract_version: 'general_screener_v2', generated_at: run.report_created_at,
    benchmark: 'QQQ', evidence_status: 'HOLD: TEST_ONLY',
    runs: [run],
    recommendations: [{
      strategy: run.strategy, run_id: run.run_id,
      symbol: 'TEST', company_name: 'Test Company', recommendation_rank: 1, score: 59,
    }],
    performance: { aggregates: [], signals: [] },
    run_briefing: report,
  };
}

async function openDailyBriefing(page, data, title = '오늘의 브리핑') {
  const encrypted = await encryptEnvelope(data, password);
  await page.route('**/data/payload.enc.json*', route => route.fulfill({ json: encrypted }));
  for (const file of ['radar-observation.json', 'market-radar.enc.json', 'radar-seasonality.enc.json', 'radar-news.enc.json']) {
    await page.route(`**/data/${file}*`, route => route.fulfill({ status: 404 }));
  }
  await page.goto(`/?briefing=${data.run_briefing.reason}#/overview`);
  await page.locator('input[type=password]').fill(password);
  await page.locator('button[type=submit]').click();
  const card = page.getByRole('region', { name: title });
  await expect(card).toBeVisible();
  return card;
}

test('daily briefing uses the overview grid, badges and controls', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const at = Date.parse('2026-12-01T16:00:00Z');
  await page.clock.setFixedTime(at);
  const card = await openDailyBriefing(page, dailyPayload(at));
  await expect(card.getByText('AI', { exact: true })).toHaveAttribute('data-available', 'true');
  await expect(card.locator('.update-badge')).toHaveAttribute('datetime', '2026-12-02');
  await expect(card.locator('.update-badge')).toHaveText('12.02 Updated');
  await expect(card.getByRole('heading', { name: 'TEST를 먼저 살펴보세요' })).toBeVisible();
  await expect(card.locator('.daily-briefing-body > h3:first-child')).toHaveText('TEST를 먼저 살펴보세요');
  await expect(card.getByText('추천 행동', {exact:true})).toHaveCount(0);
  await expect(card.locator('.daily-briefing-reason')).toHaveText([
    '장기금리 상승이 성장주에 부담을 줍니다.', 'TEST는 새 공급 계약이 강점입니다.',
  ]);
  await expect(card.getByText('다음 실적에서 계약 매출을 확인합니다.')).toHaveCount(0);
  await expect(card.getByText('판단이 달라지는 경우', {exact:true})).toBeHidden();
  await expect(card.getByText(/공시에서 확인한 계약 근거/)).toBeHidden();
  await expect(card).not.toContainText('gpt-6-luna');
  const briefing = await card.boundingBox();
  for (const selector of ['.overview-radar', '.overview-screening']) {
    const section = await page.locator(selector).boundingBox();
    expect(Math.abs(briefing.x - section.x)).toBeLessThan(1);
    expect(Math.abs(briefing.width - section.width)).toBeLessThan(1);
  }
  const starts = await page.evaluate(() => [
    '.daily-briefing h2', '.daily-briefing-body h3', '.overview-radar h2', '.overview-screening h2',
  ].map(selector => {
    const text = document.createRange();
    text.selectNodeContents(document.querySelector(selector));
    return text.getBoundingClientRect().left;
  }));
  expect(starts).toEqual(starts.map(() => starts[0]));
  const evidence = card.getByText('브리핑 근거', { exact: true });
  await page.mouse.move(0, 0);
  const radar = page.locator('.overview-radar');
  const radarFrame = await radar.evaluate(panel => {
    const card = panel.getBoundingClientRect();
    const header = panel.querySelector('header').getBoundingClientRect();
    const footer = panel.querySelector('footer').getBoundingClientRect();
    return [header.top - card.top, card.bottom - footer.bottom, header.height];
  });
  expect(radarFrame).toEqual([1, 1, (await card.locator('header').boundingBox()).height]);
  const chip = ['height', 'paddingInlineStart', 'borderRadius', 'fontFamily', 'fontSize'];
  expect(await stylesOf(card.locator('.ai-badge'), chip)).toEqual(await stylesOf(card.locator('.update-badge'), chip));
  const action = ['color', 'fontFamily', 'fontSize', 'fontWeight', 'minHeight', 'gap'];
  expect(await stylesOf(card.locator('.section-footer .section-action'), action))
    .toEqual(await stylesOf(radar.locator('.section-footer .section-action'), action));
  const [headline, market, stock] = await card.locator('.daily-briefing-body > *').evaluateAll(nodes =>
    nodes.map(node => Number.parseFloat(getComputedStyle(node).fontSize)));
  expect(headline).toBeGreaterThan(market);
  expect(market).toBe(stock);
  await expect(card.locator('.daily-briefing-reason').last()).toHaveCSS('margin-top', '8px');
  await evidence.focus();
  await page.keyboard.press('Enter');
  await expect(card.getByText('공시에서 확인한 계약 근거')).toBeVisible();
  await expect(card.getByText('판단이 달라지는 경우', {exact:true})).toBeVisible();
  await expect(card.getByRole('link', { name: '원문 보기' })).toHaveAttribute('href', 'https://example.com/filing');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await evidence.focus();
  await page.keyboard.press('Enter');
  await expect(card.getByText('공시에서 확인한 계약 근거')).toBeHidden();
  await card.getByRole('button', { name: 'TEST 종목 보기' }).click();
  await expect(page).toHaveURL(/#\/detail\/TENX\/qa-daily\/TEST$/);
  await expect(page.getByText('Test Company', { exact: true })).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/#\/overview$/);
  await expect(card.getByRole('heading', { name: 'TEST를 먼저 살펴보세요' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('a saved briefing separates the issuer from the market and skips process copy', async ({page}) => {
  const data = dailyPayload(Date.now());
  data.run_briefing.action.rationale = '오늘 시장 단계는 확인되지 않았고, '
    + '장기금리가 성장주에 부담을 줍니다. TEST는 새 공급 계약이 강점입니다.';
  const card = await openDailyBriefing(page, data);
  await expect(card.locator('.daily-briefing-reason')).toHaveText([
    '장기금리가 성장주에 부담을 줍니다.', 'TEST는 새 공급 계약이 강점입니다.',
  ]);
  await expect(card.getByText(/확인되지/)).toHaveCount(0);
});

test('a cross-screen briefing states the candidate and investment reason once', async ({page}) => {
  const data = dailyPayload(Date.now());
  data.run_briefing.action.rationale = '장기금리가 성장주에 부담을 줍니다.\n\n'
    + 'MLG와 TENX 후보 중에서는 TEST부터 볼 만합니다. '
    + 'MLG·TENX 가운데 TEST는 낮은 선행 이익배수와 높은 영업이익률이 강점입니다.';
  const card = await openDailyBriefing(page, data);
  await expect(card.locator('.daily-briefing-reason')).toHaveText([
    '장기금리가 성장주에 부담을 줍니다.',
    'APEX와 TENX 후보 중에서는 TEST부터 볼 만합니다. 예상 이익 대비 낮은 주가와 높은 영업이익률이 강점입니다.',
  ]);
});

test('a market-only briefing hides an unexplained ticker follow-up', async ({ page }) => {
  const now = Date.now();
  const data = dailyPayload(now);
  const report = data.run_briefing;
  report.evidence.push({
    ...report.evidence[0], id: 'e2', strategy: 'RADAR', symbol: null,
    text: '미국 장기금리 상승', url: null,
  });
  report.run_identities.push({
    ...report.run_identities[0], strategy: 'RADAR', run_id: 'radar-1',
    origin_kind: 'reviewed_market_feed',
  });
  Object.assign(report.action, {
    stance: 'wait', symbol: null, headline: '새 매수는 쉬어 가세요',
    rationale: '장기금리가 오르면 성장주에 부담이 커집니다.',
    watch_trigger: 'TEST가 QQQ보다 강한지 지켜보세요.', evidence_ids: ['e2'],
  });
  const card = await openDailyBriefing(page, data);
  await expect(card.getByRole('heading', { name: report.action.headline })).toBeVisible();
  await expect(card.getByText(report.action.rationale)).toBeVisible();
  await expect(card.locator('.daily-briefing-next')).toHaveCount(0);
});

test('missing inputs, service errors and expired reports keep the screener usable', async ({ page }) => {
  const now = Date.now();
  const states = [
    ['insufficient_current_context', now, '오늘의 브리핑이 아직 없습니다'],
    ['provider_timeout', now, '오늘의 브리핑을 만들지 못했습니다'],
  ];
  for (const [reason, at, headline] of states) {
    const card = await openDailyBriefing(page, dailyPayload(at, reason));
    await expect(card.getByText('AI', { exact: true })).toHaveCount(0);
    await expect(card.getByRole('heading', { name: headline })).toBeVisible();
    await expect(card).not.toContainText(/예산|타임아웃|발행|TEST를 먼저/);
    await expect(card.getByText('브리핑 근거', { exact: true })).toHaveCount(0);
    await expect(page.getByRole('heading', { name: '최신 상위 종목' })).toBeVisible();
    await card.getByRole('button', { name: '시장 흐름 보기' }).click();
    await expect(page).toHaveURL(/#\/radar$/);
    await page.unrouteAll();
  }
  const recent = await openDailyBriefing(page, dailyPayload(now - 86_400_000), '최근 브리핑');
  await expect(recent.getByRole('heading', { name: 'TEST를 먼저 살펴보세요' })).toBeVisible();
  await expect(recent.locator('.update-badge')).toHaveText(/Updated$/);
});

test('optional news failure is quiet and lock drops late sidecar responses',async({page})=>{
 test.skip(process.env.VITE_GPT_NEWS_ENABLED!=='true','Run with VITE_GPT_NEWS_ENABLED=true to test optional sidecar.');
 let release;const held=new Promise(resolve=>{release=resolve;});let requested=false;
 await page.route('**/data/payload.enc.json*',r=>r.fulfill({json:payload}));
 for(const file of ['radar-observation.json','market-radar.enc.json','radar-seasonality.enc.json'])await page.route(`**/data/${file}*`,r=>r.fulfill({status:404}));
 await page.route('**/data/radar-news.enc.json*',async route=>{requested=true;await held;try{await route.fulfill({status:503});}catch{/* Aborted on lock. */}});
 await page.goto('/#/overview');await page.locator('input[type=password]').fill(password);await page.locator('button[type=submit]').click();
 await expect(page.getByRole('heading',{name:'지난 회차와 달라진 종목'})).toBeVisible();await expect.poll(()=>requested).toBe(true);
 await page.locator('button[aria-label="스크리너 잠금"]:visible').first().click();release();
 await expect(page.locator('input[type=password]')).toBeVisible();await expect(page.locator('.radar-news')).toHaveCount(0);
 await page.locator('input[type=password]').fill(password);await page.locator('button[type=submit]').click();
 const news = page.getByRole('region', { name: '시장 주요 뉴스' });
 await expect(news.getByRole('status')).toHaveText('주요 뉴스를 불러오지 못했습니다.');
 await expect(news.getByText('AI', { exact: true })).toHaveCount(0);
 await expect(news.getByText('뉴스를 살펴본 범위')).toHaveCount(0);
 await expect(page.getByRole('heading',{name:'지난 회차와 달라진 종목'})).toBeVisible();
 await expect(page.locator('.overview-briefing')).toHaveCount(0);
});

function encryptNewsFixture(news) {
  const salt = randomBytes(16), iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', pbkdf2Sync(password, salt, 600000, 32, 'sha256'), iv);
  cipher.setAAD(Buffer.from('radar_news_v1'));
  const bytes = Buffer.concat([cipher.update(JSON.stringify(news), 'utf8'), cipher.final(), cipher.getAuthTag()]);
  return {
    envelope_version: 'radar_news_encrypted_v1', algorithm: 'AES-256-GCM', kdf: 'PBKDF2-SHA256',
    iterations: 600000, salt: salt.toString('base64'), iv: iv.toString('base64'),
    ciphertext: bytes.toString('base64'), payload_hash_kind: 'ciphertext_sha256',
    payload_hash: createHash('sha256').update(bytes).digest('hex'),
  };
}

test('authenticated market news has its own AI marker, impact and source disclosure', async ({ page }) => {
  test.skip(process.env.VITE_GPT_NEWS_ENABLED !== 'true', 'Requires the optional news sidecar.');
  const at = new Date(Date.now() - 10000).toISOString();
  const longHeadline = 'TEST_ONLY 미국 중앙은행이 정책금리 유지와 다음 회의 일정을 발표했습니다';
  const news = {
    schema_version: 'radar_news_v1', policy_version: 'TEST_ONLY', run_id: 'TEST_ONLY',
    status: 'ready', affects_beta: false, cutoff_at: at, analyzed_at: at,
    coverage: { search_complete: true },
    events: [{
      event_id: 'TEST_ONLY', headline: longHeadline, published_at: at,
      summary: 'TEST_ONLY 정책금리 결정이 발표됐다.', why_it_matters: 'TEST_ONLY 차기 정책 경로가 중요하다.',
      watch_point: '다음 고용 지표를 확인한다.',
      market_impact: { direction: 'neutral', scope: '미국 주식', condition: '차기 정책 경로는 미확정입니다.' },
      sources: [{ url: 'https://example.com/release', published_at: at }],
    }],
  };
  news.events.push(...['고용 증가세 둔화', '국채 금리 하락'].map((headline, index) => ({
    ...news.events[0], event_id: `TEST_ONLY-${index}`, headline,
    market_impact: { direction: index ? 'positive' : 'negative', scope: '미국 주식', condition: '다음 자료 확인 필요' },
  })));
  let envelope = encryptNewsFixture(news);
  const overviewPayload = await encryptEnvelope(dailyPayload(Date.now()), password);
  await page.route('**/data/payload.enc.json*', route => route.fulfill({ json: overviewPayload }));
  await page.route('**/data/radar-news.enc.json*', route => route.fulfill({ json: envelope }));
  for (const file of ['radar-observation.json', 'market-radar.enc.json', 'radar-seasonality.enc.json']) {
    await page.route(`**/data/${file}*`, route => route.fulfill({ status: 404 }));
  }
  await page.goto('/#/radar');
  await page.locator('input[type=password]').fill(password);
  await page.locator('button[type=submit]').click();
  const section = page.getByRole('region', { name: '시장 주요 뉴스' });
  await expect(section.getByText('AI', { exact: true })).toHaveAttribute('data-available', 'true');
  await expect(page.locator('.radar-score-meta')).toHaveCount(1);
  await expect(page.locator('.radar-gauge .ai-badge')).toHaveCount(0);
  const heading = ['fontFamily', 'fontSize', 'fontWeight', 'lineHeight'];
  expect(await stylesOf(section.getByRole('heading', { name: '시장 주요 뉴스' }), heading))
    .toEqual(await stylesOf(page.locator('.radar-gauge .radar-score-meta h2'), heading));
  await expect(section.locator('.update-badge')).toHaveText(/Updated$/);
  const rows = section.getByRole('article');
  await expect(rows).toHaveCount(3);
  await expect(section.locator('.news-impact')).toHaveText(['중립', '부정', '긍정']);
  const first = rows.first();
  const neutralBadge = first.locator('.news-impact');
  await expect(neutralBadge).toHaveAttribute('data-direction', 'neutral');
  const badgeSize = ['height', 'paddingInlineStart', 'borderRadius', 'fontFamily', 'fontSize'];
  expect(await stylesOf(neutralBadge, badgeSize))
    .toEqual(await stylesOf(section.locator('.ai-badge'), badgeSize));
  const colors = await neutralBadge.evaluate(node => {
    const sample = document.createElement('span');
    sample.style.color = 'var(--gs-text)';
    node.append(sample);
    const pair = [getComputedStyle(node).color, getComputedStyle(sample).color];
    sample.remove();
    return pair;
  });
  expect(colors[0]).toBe(colors[1]);
  await expect(first.locator('.radar-news-detail')).toBeHidden();
  await expect(section.locator('[aria-label="출처 확인 수준"]:visible')).toHaveCount(0);
  const title = first.getByText(longHeadline, {exact:true});
  await title.scrollIntoViewIfNeeded();
  const closedTitle = await title.boundingBox();
  await title.click();
  expect(await title.boundingBox()).toEqual(closedTitle);
  await expect(first.getByText('다음 고용 지표를 확인합니다.', {exact:false})).toBeVisible();
  await expect(first.getByText('다음에 볼 것', {exact:true})).toHaveCount(0);
  await expect(first.locator('.radar-news-detail > p')).toHaveText([
    '다음 고용 지표를 확인합니다.',
    'TEST_ONLY 정책금리 결정이 발표됐습니다.',
    'TEST_ONLY 차기 정책 경로가 중요합니다.',
  ]);
  const detailColors = () => first.locator('.radar-news-detail > p').evaluateAll(nodes =>
    nodes.map(node => getComputedStyle(node).color));
  const radarColors = await detailColors();
  expect(radarColors).toHaveLength(3);
  expect(radarColors[0]).toBe(colors[1]);
  expect(radarColors[1]).toBe(radarColors[2]);
  expect(radarColors[0]).not.toBe(radarColors[1]);
  await first.getByText('출처와 시각', {exact:true}).click();
  await expect(first.getByRole('link', {name:'원문'})).toHaveAttribute('href', 'https://example.com/release');
  await expect(first.getByText('뉴스 기준 시각', {exact:false})).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.evaluate(() => { location.hash = '#/overview'; });
  await expect(page.locator('.daily-briefing + .radar-news')).toBeVisible();
  await expect(page.locator('.radar-news + .overview-radar')).toBeVisible();
  const [briefingBox, newsBox] = await Promise.all([
    page.locator('.daily-briefing').boundingBox(), section.boundingBox(),
  ]);
  expect(briefingBox.x).toBeCloseTo(newsBox.x, 0);
  expect(briefingBox.width).toBeCloseTo(newsBox.width, 0);
  expect(await stylesOf(section.getByRole('heading', { name: '시장 주요 뉴스' }), heading))
    .toEqual(await stylesOf(page.getByRole('heading', { name: '오늘의 브리핑' }), heading));
  await expect(rows).toHaveCount(3);
  await title.click();
  expect(await detailColors()).toEqual(radarColors);

  envelope = encryptNewsFixture({ ...news, events: [
    { ...news.events[0], market_impact: { ...news.events[0].market_impact, direction: 'uncertain' } },
    ...news.events.slice(1),
  ] });
  await page.reload();
  await page.getByLabel('비밀번호').fill(password);
  await page.getByRole('button', { name: '스크리너 열기' }).click();
  await expect(rows).toHaveCount(3);
  await expect(first.locator('.news-impact')).toHaveCount(0);
  await first.locator('summary').first().click();
  await first.getByText('출처와 시각', { exact: true }).click();
  await expect(first.getByText('시장 영향 불확실', { exact: true })).toBeVisible();

  envelope = encryptNewsFixture({ ...news, events: [{ ...news.events[0], headline: '市場公告' }, ...news.events.slice(1)] });
  await page.reload();
  await page.locator('input[type=password]').fill(password);
  await page.locator('button[type=submit]').click();
  await expect(rows).toHaveCount(2);
  await expect(section.getByText('市場公告')).toHaveCount(0);

  envelope = encryptNewsFixture({ ...news, events: [] });
  await page.reload();
  await page.locator('input[type=password]').fill(password);
  await page.locator('button[type=submit]').click();
  await expect(section.getByRole('status')).toHaveText('확인한 범위에서 주요 뉴스를 찾지 못했습니다.');
  await expect(section.getByText('AI', { exact: true })).toHaveCount(0);
  await expect(section.getByRole('article')).toHaveCount(0);
});

test('MLG AI-only evidence is visible without inventing a news event',async({page},testInfo)=>{
 const data={contract_version:'general_screener_v2',generated_at:'2026-11-07T10:01:00Z',benchmark:'QQQ',evidence_status:'HOLD: PRICE_OBSERVATION_ARCHIVE_PENDING',runs:[{strategy:'MLG',run_id:'qa-ai',report_created_at:'2026-11-07T10:01:00Z'}],recommendations:[{strategy:'MLG',run_id:'qa-ai',symbol:'TESTAI',recommendation_rank:1,score:63,screening_price:100,current_price:101,current_price_as_of:'2026-11-06',qualitative:{status:'evaluated',legacy_a:0,adopted_a:3,legacy_e:.65,adopted_e:.65,score_delta:3,data_as_of:'2026-11-07T10:00:00Z',analyzed_at:'2026-11-07T10:01:00Z',events:[],ai_supply:'eligible',ai_evidence:{symbol:'TESTAI',source_url:'https://example.com/filing',published_at:'2026-11-06T10:00:00Z',role:'model_cloud'}}}],performance:{aggregates:[],signals:[]}};
 data.recommendations[0].verdict = '관찰 후보';
 data.recommendations[0].detail = {
  contract_version: 'recommendation_detail_v1', status: 'complete',
  thesis: {summary: null, catalyst: null},
  risks: [{code: 'primary_risk', label: '정책/보조금 민감도', category: 'fundamental', basis: 'deterministic_public_formatter'}],
  drivers: [
   {code: 'growth_outlook', label: '성장 전망', value: '매출 +19.0% | EPS +28.0%', format: 'text', basis: 'deterministic_public_formatter'},
   {code: 'valuation', label: '밸류에이션', value: '12개월 FW PE 17.0x vs 섹터 21.0x', format: 'text', basis: 'deterministic_public_formatter'},
  ],
  timing: {rsi14: null, heat: 'unknown', warning: null, price_as_of: null},
  score_breakdown: {score_name: 'production_score', total: 63, aggregation: 'strategy_native_non_additive', dimensions: []},
 };
 data.stock_briefings = [{
  schema_version: 'general_screener_stock_briefing_v1', strategy: 'MLG', run_id: 'qa-ai',
  source_at: '2026-11-07T10:01:00Z', generated_at: '2026-11-07T10:03:00Z',
  model: 'gpt-6.2-sol', source_sha256: 'a'.repeat(64), request_hash: 'b'.repeat(64),
  entries: [{symbol: 'TESTAI', lead: '이익 성장과 가격의 조합이 강점입니다.',
    explanation: '예상 이익으로 보면 업종보다 낮은 가격이 선정에 힘을 보탰습니다.',
    evidence_ids: ['growth_outlook','valuation']}],
 }];
 const encrypted=await encryptEnvelope(data,password);
 await page.route('**/data/payload.enc.json*',r=>r.fulfill({json:encrypted}));
 for(const file of ['radar-observation.json','market-radar.enc.json','radar-seasonality.enc.json','radar-news.enc.json'])await page.route(`**/data/${file}*`,r=>r.fulfill({status:404}));
 await page.goto('/#/detail/MLG/qa-ai/TESTAI');await page.locator('input[type=password]').fill(password);await page.locator('button[type=submit]').click();
 const opinion=page.getByRole('region',{name:'TESTAI 종목 해설'});
 await expect(opinion.locator('strong')).toHaveText(data.stock_briefings[0].entries[0].lead);
 await expect(opinion).toContainText(data.stock_briefings[0].entries[0].explanation);
 await expect(opinion.getByText('AI',{exact:true})).toHaveAttribute('data-available','true');
 await expectStockGrid(page);
 const candidate = page.locator('.candidate-reason');
 await expect(page.locator('dd.is-watch')).toHaveText('관찰 후보');
 await expect(page.locator('.stock-opinion + .candidate-reason')).toHaveCount(1);
 await expect(candidate).toHaveText('관찰 이유 정책이나 보조금이 바뀌면 수요와 실적에 영향을 받을 수 있습니다.');
 expect(await stylesOf(candidate, ['fontFamily', 'fontSize', 'lineHeight']))
  .toEqual(await stylesOf(opinion.locator('p').first(), ['fontFamily', 'fontSize', 'lineHeight']));
 const panel=await openStockEvidence(page,'TESTAI');
 await expect(panel).toContainText('모델·클라우드 공급');await expect(panel).toContainText('0 → 3');
 await expect(panel.getByText('AI',{exact:true})).toHaveAttribute('data-available','true');
 await panel.getByText('점수와 출처',{exact:true}).click();
 await panel.getByText('출처와 시각',{exact:true}).click();
 await expect(panel.getByRole('link',{name:'사업 근거 원문'})).toHaveAttribute('href','https://example.com/filing');
 await expect(panel).not.toContainText('반영할 사건 없음');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await panel.screenshot({path:testInfo.outputPath('mlg-ai-evidence.png')});
});


test('MLG limited positive and mixed assertions display the adopted score and excluded reasons',async({page},testInfo)=>{
 const excluded=(id,basis)=>({...event,id,scoring_basis:basis,scoring_excluded:true,scoring_exclusion_reason:basis+'_excluded',q:0,mlg_state:'neutral',model_q:1,model_mlg_state:'positive'});
 const q={status:'cached',legacy_a:3,adopted_a:3,legacy_e:.65,adopted_e:.8,score_delta:.9,
  data_as_of:'2026-11-07T10:00:00Z',analyzed_at:'2026-11-07T10:01:00Z',events:[
   excluded('analyst','analyst_view'),excluded('gift','donation'),
   {...event,id:'contract-fact',scoring_basis:'business_event',q:1,mlg_state:'positive'},
   {...event,id:'routine',reason:'TEST_ONLY 정기 납품을 완료했습니다.',scoring_basis:'business_event',q:0,mlg_state:'neutral',new_state:false}]};
 const data={contract_version:'general_screener_v2',generated_at:'2026-11-07T10:01:00Z',benchmark:'QQQ',evidence_status:'HOLD: PRICE_OBSERVATION_ARCHIVE_PENDING',runs:[{strategy:'MLG',run_id:'qa-mixed',report_created_at:'2026-11-07T10:01:00Z'}],recommendations:[{strategy:'MLG',run_id:'qa-mixed',symbol:'TEST',recommendation_rank:1,score:63,screening_price:100,current_price:101,current_price_as_of:'2026-11-06',qualitative:q}],performance:{aggregates:[],signals:[]}};
 const before=JSON.stringify(data),encrypted=await encryptEnvelope(data,password),errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/data/payload.enc.json*',r=>r.fulfill({json:encrypted}));
 for(const file of ['radar-observation.json','market-radar.enc.json','radar-seasonality.enc.json','radar-news.enc.json'])await page.route(`**/data/${file}*`,r=>r.fulfill({status:404}));
 await page.goto('/#/detail/MLG/qa-mixed/TEST');await page.locator('input[type=password]').fill(password);await page.locator('button[type=submit]').click();
 const panel=await openStockEvidence(page,'TEST');
 await expect(panel).toContainText('0.65 → 0.8');await expect(panel).toContainText('0.9');
 await panel.getByText('점수와 출처',{exact:true}).click();
 await expect(panel.getByText('긍정',{exact:true})).toBeVisible();await expect(panel.getByText('중립',{exact:true})).toBeVisible();
 await panel.getByText('점수에 반영하지 않은 소식 2건',{exact:true}).click();
 await expect(panel.getByText('애널리스트 의견',{exact:true})).toBeVisible();await expect(panel.getByText('기부 자체',{exact:true})).toBeVisible();
 await expect(panel.getByText('점수에 반영하지 않음',{exact:true})).toHaveCount(2);
 await panel.locator('.briefing-stock-event').first().getByText('출처와 시각',{exact:true}).click();
 await expect(panel.getByRole('link',{name:'원문',exact:true}).first()).toHaveAttribute('href','https://example.com/filing');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await panel.screenshot({path:testInfo.outputPath('mlg-mixed-TEST_ONLY.png')});
 expect(JSON.stringify(data)).toBe(before);expect(errors).toEqual([]);
 await page.locator('button[aria-label="스크리너 잠금"]:visible').first().click();await expect(panel).toHaveCount(0);
});

test('data-contract failure after authentication does not tell the reader to change password', async({page})=>{
  const invalid=await encryptEnvelope({contract_version:'TEST_ONLY_invalid'},password);
  await page.route('**/data/payload.enc.json*',route=>route.fulfill({json:invalid}));
  await page.goto('/#/overview');
  const pass=page.locator('input[type=password]'),submit=page.locator('button[type=submit]');
  await pass.fill('TEST_ONLY_wrong');await submit.click();
  await expect(page.getByRole('alert')).toContainText('비밀번호를 다시 입력해 주세요');
  await pass.fill(password);await submit.click();
  await expect(page.getByRole('alert')).toContainText('스크리너를 열지 못했습니다. 잠시 후 다시 시도해 주세요.');
  await expect(page.getByRole('alert')).not.toContainText('TEST_ONLY');
  await expect(page.locator('.app-shell')).toHaveCount(0);
});

test('payload load failure offers retry and then accepts the same password', async ({page}) => {
  let canLoad = false;
  let retried = false;
  await page.route('**/data/payload.enc.json*', route => {
    if (!canLoad) return route.fulfill({status: 503});
    retried = true;
    return route.fulfill({json: payload});
  });
  await page.route('**/data/radar*', route => route.fulfill({status: 404}));
  await page.route('**/data/market-radar.enc.json*', route => route.fulfill({status: 404}));
  await page.goto('/#/overview');
  await expect(page.getByRole('alert')).toHaveText('스크리너를 불러오지 못했습니다.');
  canLoad = true;
  await page.getByRole('button', {name: '다시 불러오기'}).click();
  await page.getByLabel('비밀번호').fill(password);
  await page.getByRole('button', {name: '스크리너 열기'}).click();
  await expect(page.getByRole('heading', {name: '최신 상위 종목'})).toBeVisible();
  expect(retried).toBe(true);
});
