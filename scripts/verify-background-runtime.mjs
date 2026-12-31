import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';

const base = (process.argv[2] || 'http://localhost:4321').replace(/\/$/, '');
const out = resolve(process.argv[3] || '../artifacts/background-runtime-repair-20261231');
mkdirSync(out, { recursive: true });
const report = { base, at: new Date().toISOString(), cases: [] };
const browser = await chromium.launch({ headless: true, args: ['--enable-gpu', '--use-angle=d3d11', '--ignore-gpu-blocklist'] });

async function painted(page, id) {
  await page.waitForFunction(id => {
    const canvas = document.getElementById(id);
    return canvas?.width > 300 && Number(getComputedStyle(canvas).opacity) > .95;
  }, id, { timeout: 30000 });
  await page.waitForTimeout(700);
  return page.evaluate(id => {
    const canvas = document.getElementById(id);
    const pixels = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
    let litPixels = 0;
    for (let i = 3; i < pixels.length; i += 4) if (pixels[i] > 8) litPixels++;
    return { width: canvas.width, height: canvas.height, litPixels };
  }, id);
}

try {
  for (const scenario of [
    { name: 'home-desktop', route: '/', viewport: { width: 1440, height: 900 } },
    { name: 'post-desktop', route: '/posts/hello-world/', viewport: { width: 1440, height: 900 } },
    { name: 'home-mobile', route: '/', viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
  ]) {
    const { name, route, ...options } = scenario;
    const context = await browser.newContext({ ...options, locale: 'zh-CN' });
    const page = await context.newPage();
    const result = { name, errors: [], clicks: [] };
    report.cases.push(result);
    page.on('pageerror', error => result.errors.push(String(error)));
    const response = await page.goto(base + route, { waitUntil: 'domcontentloaded', timeout: 180000 });
    assert.equal(response.status(), 200, `${name}: page failed to load`);
    await page.waitForFunction(() => ['#nav-theme-toggle a', '#darkmode'].every(selector => {
      const island = document.querySelector(selector)?.closest('astro-island');
      return island && !island.hasAttribute('ssr');
    }), null, { timeout: 60000 });
    result.snow = await painted(page, 'theme-snow-mid');
    assert(result.snow.litPixels > 30, `${name}: snow canvas is blank`);
    await page.screenshot({ path: join(out, `${name}-snow.png`) });
    await page.evaluate(() => {
      window.__backgroundInput = { down: null, changes: [] };
      document.addEventListener('pointerdown', event => {
        if (event.target instanceof Element && event.target.closest('#nav-theme-toggle, #darkmode')) {
          window.__backgroundInput.down = event.timeStamp;
        }
      }, { capture: true });
      new MutationObserver(records => {
        if (window.__backgroundInput.down !== null && records.some(record => record.attributeName === 'data-theme')) {
          window.__backgroundInput.changes.push(performance.now() - window.__backgroundInput.down);
          window.__backgroundInput.down = null;
        }
      }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    });

    let button = page.locator('#nav-theme-toggle a');
    if (!await button.isVisible()) {
      await page.locator('#rightside-config').click();
      button = page.locator('#darkmode');
    }
    // Click real controls repeatedly; do not dispatch synthetic toggle events.
    for (let click = 0; click < 7; click++) {
      const before = await page.evaluate(() => document.documentElement.dataset.theme);
      const start = Date.now();
      await button.click({ timeout: 10000 });
      await page.waitForFunction(old => document.documentElement.dataset.theme !== old, before, { timeout: 3000 });
      const state = await page.evaluate(() => ({ theme: document.documentElement.dataset.theme, background: document.documentElement.dataset.background }));
      result.clicks.push({ elapsedMs: Date.now() - start, ...state });
      assert.equal(state.background, state.theme === 'dark' ? 'universe' : 'snow');
      await page.waitForTimeout(80);
    }
    result.stars = await painted(page, 'universe');
    assert(result.stars.litPixels > 30, `${name}: star canvas is blank`);
    result.inputToThemeMs = await page.evaluate(() => window.__backgroundInput.changes);
    assert.equal(result.inputToThemeMs.length, 7, `${name}: a real click was lost`);
    await page.evaluate(() => window.showToast('Notification must not block the navigation', 4000));
    result.notice = await page.evaluate(() => {
      const notice = document.getElementById('global-activity-bar');
      const nav = document.getElementById('nav');
      return { pointerEvents: getComputedStyle(notice).pointerEvents, top: notice.getBoundingClientRect().top, navBottom: nav.getBoundingClientRect().bottom };
    });
    assert.equal(result.notice.pointerEvents, 'none', `${name}: a notice intercepts navigation clicks`);
    const configButton = page.locator('#rightside-config');
    const expanded = await configButton.getAttribute('aria-expanded');
    await configButton.click();
    assert.notEqual(await configButton.getAttribute('aria-expanded'), expanded, `${name}: settings button did not respond during a notice`);
    await page.screenshot({ path: join(out, `${name}-stars.png`) });
    assert.deepEqual(result.errors, [], `${name}: client runtime errors`);
    console.log(JSON.stringify(result));
    await context.close();
  }
} catch (error) {
  report.error = String(error.stack || error);
  console.error(report.error);
  process.exitCode = 1;
} finally {
  await browser.close();
  writeFileSync(join(out, 'report.json'), JSON.stringify(report, null, 2));
}
