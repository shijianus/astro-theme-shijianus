import { test, expect } from '@playwright/test';

// Run with one worker against a local static build. For the December audit's
// three-port fixture, BLOG_AUDIT_PORT enables raw samples and its paced origin.
const audit = Number(process.env.BLOG_AUDIT_PORT);
const port = audit || Number(process.env.BLOG_TEST_PORT || 4321);
const origin = `http://127.0.0.1:${port}`;
const paced = `http://127.0.0.1:${port + 2}`;
const tag = process.env.BLOG_RUN_TAG || 'final';
const article = '/posts/readable-geek-interfaces/';
const showcase = '/posts/content-formats-and-markup-mastery/';
const median = values => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];

const channel = process.env.BLOG_BROWSER_CHANNEL || 'chromium';
test.use({ channel: channel === 'shell' ? undefined : channel, locale: 'zh-CN', colorScheme: 'light', deviceScaleFactor: 1 });
test.setTimeout(180_000);

async function visit(page, url, name) {
  const response = await page.goto(url);
  expect(response?.status()).toBe(200);
  if (audit) await page.addScriptTag({ type: 'module', url: '/__bench/metrics.mjs' });
  // Fixed observation point relative to navigation, not the time of the load event.
  await page.evaluate(() => new Promise(resolve => setTimeout(resolve, Math.max(0, 4100 - performance.now()))));
  if (audit) console.log(await page.evaluate(label => window.__bench.load(label), name));
  const timing = await page.evaluate(() => {
    const [nav] = performance.getEntriesByType('navigation');
    const resources = performance.getEntriesByType('resource').filter(r => !r.name.includes('/__bench/'));
    return {
      load: nav.loadEventEnd,
      bytes: resources.reduce((sum, r) => sum + r.transferSize, nav.transferSize),
      fcp: performance.getEntriesByName('first-contentful-paint')[0]?.startTime,
      heavy: resources.filter(r => /youtube(?:-nocookie)?\.com|player\.bilibili|player\.vimeo|\/full\.|\/cn2t\.|\/mindmap-runtime\.|\/avatar-dynamic[^/]*\.mp4|\/default\.png|\/page\/2\/$/.test(r.name)).map(r => r.name),
    };
  });
  console.log(name, timing);
  expect.soft(timing.load).toBeGreaterThan(0);
  expect.soft(timing.fcp).toBeGreaterThan(0);
  expect.soft(timing.heavy).toEqual([]);
  return timing;
}

async function roll(page, name) {
  await page.evaluate(label => window.__bench.start('wheel', label, 0), name);
  for (const dy of [400, 400, 400, -400, -400, -400]) {
    await page.mouse.wheel(0, dy);
    await page.waitForTimeout(210);
  }
  const result = await page.evaluate(() => window.__bench.finish());
  console.log(name, result);
  const [fps, p95, max, , travel] = result[4];
  expect.soft(travel, name).toBeGreaterThanOrEqual(800);
  return { fps, p95, max };
}

for (const [width, height] of [[1440, 900], [390, 844]]) {
  test(`reading and scrolling ${width}`, async ({ page, browser }) => {
    console.log('Chromium', browser.version());
    const errors = [];
    page.on('pageerror', err => errors.push(err.message));
    await page.setViewportSize({ width, height });
    const home = [], runs = [], slow = [];
    const control = async phase => {
      await page.goto(origin + '/__bench/control');
      await page.addScriptTag({ type: 'module', url: '/__bench/metrics.mjs' });
      await page.mouse.move(width * .45, height * .55);
      const sample = await roll(page, `${tag}-control-${width}-${phase}`);
      expect.soft(sample.fps, 'Control page cadence').toBeGreaterThanOrEqual(50);
    };
    if (audit) await control('begin');
    for (let i = 1; i <= 3; i++) {
      const name = `${tag}-home-${width}-${i}`;
      home.push(await visit(page, origin + '/', name));
      await expect(page.locator('#recent-posts')).toBeVisible();
      await expect(page.locator('#loading-box')).toHaveCount(0);
      if (audit) {
        await page.mouse.move(width * .45, height * .55);
        runs.push(await roll(page, name));
        if (width === 1440) slow.push(await visit(page, paced + '/', `${tag}-paced-${i}`));
      }
    }
    if (audit) await control('end');
    expect.soft(median(home.map(r => r.load))).toBeLessThan(1500);
    expect.soft(median(home.map(r => r.bytes))).toBeLessThan(1.5 * 1048576);
    if (slow.length) expect.soft(median(slow.map(r => r.load))).toBeLessThan(3000);
    if (runs.length) {
      expect.soft(median(runs.map(r => r.fps))).toBeGreaterThanOrEqual(50);
      expect.soft(median(runs.map(r => r.p95))).toBeLessThanOrEqual(34);
    }
    await visit(page, origin + article, `${tag}-post-${width}`);
    await expect(page.locator('#article-container')).toBeVisible();
    if (audit) await roll(page, `${tag}-post-${width}`);
    await visit(page, origin + '/archives/', `${tag}-archives-${width}`);
    await visit(page, origin + '/guestbook/', `${tag}-guestbook-${width}`);
    await visit(page, origin + showcase, `${tag}-complex-${width}`);
    await expect(page.locator('.article-translation-variant')).toHaveCount(1);
    await expect(page.locator('iframe[src*="youtube"]')).toHaveCount(0);
    expect(errors).toEqual([]);
  });
}

test('first use of dialogs, keyboard search and article translations', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(origin + '/');
  await page.locator('astro-island[component-export="ThemeOverlays"][ssr]').waitFor({ state: 'detached' });
  await page.locator('#search-button a').click();
  const field = page.locator('#local-search.show input');
  await expect(field).toBeFocused();
  await field.fill('Markdown');
  const results = page.locator('#local-search .search-result-item');
  await expect(results).not.toHaveCount(0);
  const count = await results.count();
  for (let i = 0; i < 3; i++) {
    await field.press('x');
    await expect(results).toHaveCount(0);
    await field.press('Backspace');
    await expect(results).toHaveCount(count);
  }
  await field.press('Escape');
  await expect(page.locator('#local-search.show')).toHaveCount(0);
  await page.locator('#center-console-button-astro button').click();
  await expect(page.locator('#console.show .console-activity-grid .activity-cell')).toHaveCount(364);
  await page.keyboard.press('Escape');
  await expect(page.locator('#console.show')).toHaveCount(0);
  await page.locator('#nav-notification a').click();
  await expect(page.locator('.theme-account-overlay.show .theme-account-drawer')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.theme-account-overlay.show')).toHaveCount(0);
  await page.goto(origin + showcase);
  const body = page.locator('.article-translation-variant');
  const initial = await body.getAttribute('data-lang');
  const originalTitle = await page.title();
  for (const lang of ['en', 'fr', initial]) {
    await page.evaluate(lang => window.switchArticleLanguage(lang), lang);
    await expect(body).toHaveCount(1);
    await expect(body).toHaveAttribute('data-lang', lang);
    await expect(page.locator('#card-toc .toc-item:visible').first()).toBeVisible();
    await expect(page.locator('iframe[src*="youtube"]')).toHaveCount(0);
  }
  expect(await page.title()).toBe(originalTitle);
});

test('Lab studio search, bookmarks and local scene survive reload', async ({ page }) => {
  test.setTimeout(60000);
  await page.goto(origin + '/lab/');
  const search = page.getByRole('searchbox', { name: '搜索作品、作者或技术' });
  await search.fill('三叶环结');
  await expect(page.locator('.studio-card')).toHaveCount(1);
  await page.getByRole('button', { name: '收藏三叶环结', exact: true }).click();
  await search.fill('');
  await page.getByRole('button', { name: '收藏', exact: true }).click();
  await expect(page.locator('.studio-card')).toHaveCount(1);
  await page.reload();
  await expect(page.getByRole('searchbox', { name: '搜索作品、作者或技术' })).toBeEnabled();
  await page.getByRole('button', { name: '收藏', exact: true }).click();
  await expect(page.locator('.studio-card')).toHaveCount(1);
  await page.getByRole('button', { name: '新建作品', exact: true }).click();
  await page.getByPlaceholder('给这份创作起个名字').fill('Browser acceptance scene');
  await page.getByPlaceholder('你希望随作品展示的名字').fill('Local reader');
  await page.getByRole('button', { name: '保存到本机作品', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Browser acceptance scene', exact: true }).first()).toBeVisible();
  await page.goto(origin + '/lab/');
  await expect(page.getByRole('searchbox', { name: '搜索作品、作者或技术' })).toBeEnabled();
  await page.getByRole('button', { name: '本机作品', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Browser acceptance scene', exact: true })).toBeVisible();
});
