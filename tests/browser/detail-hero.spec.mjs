import { expect, test } from '@playwright/test';
import { encryptEnvelope } from '../../src/crypto/envelope.js';

const password = 'TEST_ONLY_DETAIL_HERO';
const stamp = '2026-12-09T10:01:00Z';
const cases = [
  { strategy: 'MLG', run_id: 'layout-mlg', symbol: 'TESTMLG', score: 90.25 },
  { strategy: 'TENX', run_id: 'layout-tenx', symbol: 'TESTTENX', score: 67.42 },
];
const payload = await encryptEnvelope({
  contract_version: 'general_screener_v2',
  generated_at: stamp,
  benchmark: 'QQQ',
  evidence_status: 'HOLD: TEST_ONLY',
  runs: cases.map(({ strategy, run_id }) => ({
    strategy, run_id, report_created_at: stamp, report_date: '2026-12-09',
  })),
  recommendations: cases.map(row => ({
    ...row, company_name: 'Example Company', recommendation_rank: 1,
    current_price: 89.60, current_price_as_of: '2026-12-08', screening_price: 90.50,
    verdict: '핵심 후보',
  })),
  performance: { aggregates: [], signals: [] },
}, password);

for (const { strategy, run_id, symbol } of cases) {
  test(`${strategy} detail uses the shared score and rank scale and returns to selection`, async ({ page }, info) => {
    await page.route('**/data/payload.enc.json*', route => route.fulfill({ json: payload }));
    for (const file of ['radar-observation.json', 'market-radar.enc.json', 'radar-seasonality.enc.json', 'radar-news.enc.json']) {
      await page.route(`**/data/${file}*`, route => route.fulfill({ status: 404 }));
    }
    await page.goto(`/#/detail/${strategy}/${run_id}/${symbol}`);
    await page.locator('input[type=password]').fill(password);
    await page.locator('button[type=submit]').click();

    const title = page.getByRole('heading', { name: symbol, exact: true });
    await expect(title).toBeVisible();
    const back = page.getByRole('button', { name: '선정 목록으로 돌아가기', exact: true });
    await expect(back).toHaveText('선정 목록');
    const header = page.locator('.full-detail-header');
    await expect(header).toContainText('2026-12-09 선정');
    const hero = page.locator('.dossier-hero');
    const metrics = await hero.locator('dl dd').evaluateAll(nodes => nodes.map(el => {
      const { fontSize, fontFamily, fontWeight, lineHeight } = getComputedStyle(el);
      const { top, left, height } = el.getBoundingClientRect();
      return { fontSize, fontFamily, fontWeight, lineHeight, top: Math.round(top), left: Math.round(left), height: Math.round(height) };
    }));
    expect(metrics).toHaveLength(4);
    expect(metrics[0].fontSize).toBe('22px');
    for (const key of ['fontSize', 'fontFamily', 'fontWeight', 'lineHeight', 'top', 'height']) {
      expect(metrics[1][key], key).toBe(metrics[0][key]);
    }
    expect(parseFloat(metrics[2].fontSize)).toBeLessThan(22);
    expect(parseFloat(metrics[3].fontSize)).toBeLessThan(22);
    const [nav, meta, ticker] = await Promise.all([
      back.boundingBox(), header.locator('div').boundingBox(), title.boundingBox(),
    ]);
    expect(nav.height).toBeGreaterThanOrEqual(44);
    expect(nav.width).toBeGreaterThanOrEqual(44);
    expect(Math.abs(nav.x - ticker.x)).toBeLessThanOrEqual(1);
    expect(nav.x + nav.width).toBeLessThan(meta.x);
    expect(await back.evaluate(el => getComputedStyle(el).fontSize)).toBe('14px');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    if (page.viewportSize().width <= 720) {
      expect(metrics[2].left).toBe(metrics[0].left);
      expect(metrics[3].left).toBe(metrics[1].left);
      expect(metrics[2].top).toBe(metrics[3].top);
      expect(metrics[2].top).toBeGreaterThan(metrics[0].top);
    }
    await page.screenshot({ path: info.outputPath(`detail-hero-${strategy}-TEST_ONLY.png`) });
    await back.click();
    const name = strategy === "MLG" ? "APEX" : strategy;
    await expect(page).toHaveURL(new RegExp(`#/selection/${name}/${run_id}$`));
  });
}

test('APEX branding is consistent across the product and legacy links still work', async ({ page }) => {
  await page.route('**/data/payload.enc.json*', route => route.fulfill({ json: payload }));
  for (const file of ['radar-observation.json', 'market-radar.enc.json', 'radar-seasonality.enc.json', 'radar-news.enc.json']) {
    await page.route(`**/data/${file}*`, route => route.fulfill({ status: 404 }));
  }
  await page.goto('/#/overview');
  await page.locator('input[type=password]').fill(password);
  await page.locator('button[type=submit]').click();
  await expect(page.locator('.visit-strategy-heading strong')).toHaveText(['APEX','TENX']);
  await expect(page.getByRole('region', {name:'APEX 상위 종목'})).toBeVisible();
  await expect(page.getByRole('region', {name:'APEX 20거래일 수익률'})).toBeVisible();
  const searchOpen = page.getByRole('button', {name:'전체 선정 기록 검색 열기'});
  if (await searchOpen.isVisible()) await searchOpen.click();
  await page.getByPlaceholder('전체 기록에서 티커 또는 회사명').fill('APEX TESTMLG');
  await expect(page.locator('.global-search-context')).toContainText('APEX ·');
  await page.locator('.global-search-results button').first().click();
  await expect(page).toHaveURL(/#\/detail\/APEX\/layout-mlg\/TESTMLG$/);
  await expect(page.locator('.full-detail-header')).toContainText('APEX · 중대형 성장주');
  await page.getByRole('button', {name:'선정 목록으로 돌아가기',exact:true}).click();
  await expect(page.locator('.run-title-row h1')).toHaveText('APEX');
  await expect(page).toHaveTitle(/APEX 스크리너/);
  await page.evaluate(() => location.hash = '#/selection/TENX');
  await expect(page.locator('.run-title-row h1')).toHaveText('TENX');
  await page.evaluate(() => location.hash = '#/performance/MLG');
  await expect(page).toHaveURL(/#\/performance\/APEX$/);
  await expect(page.locator('#performance-title')).toHaveText('APEX vs 나스닥100');
  await expect(page).toHaveTitle(/APEX 성과/);
  await page.evaluate(() => location.hash = '#/history');
  await expect(page.locator('.history-engine').filter({hasText:'APEX'})).toHaveCount(1);
  await expect(page.locator('.history-engine').filter({hasText:'TENX'})).toHaveCount(1);
  await page.evaluate(() => location.hash = '#/methodology/mlg');
  await expect(page).toHaveURL(/#\/methodology\/apex$/);
  await expect(page.locator('.method-hero-card p')).toHaveText('APEX');
  await expect(page.getByRole('region',{name:'APEX 종목을 고르는 방법'})).toBeVisible();
});
