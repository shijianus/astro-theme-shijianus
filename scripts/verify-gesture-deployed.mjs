import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium, expect } from '@playwright/test';

// Read-only live verification against explicitly selected deployment. Zero writes / zero view increments.
assert.ok(process.env.GESTURE_BASE_URL, 'Set GESTURE_BASE_URL to the deployment under review');
const base = new URL(process.env.GESTURE_BASE_URL).origin;
const id = process.env.GESTURE_ID || 'pinned_welcome_official';
const output = resolve(process.env.GESTURE_SHOTS || '/tmp/gesture-deployed-review');
await mkdir(output, { recursive: true });
const browser = await chromium.launch();
const result = {
  base,
  id,
  viewports: [],
  screenshots: [],
  interactions: [],
  pageErrors: [],
  assetFailures: [],
  blockedWrites: [],
};

try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
  await context.addInitScript(() => localStorage.setItem('shijianus-theme', 'dark'));
  await context.route('**/*', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method())) {
      result.blockedWrites.push({ path: url.pathname, method: request.method() });
      return route.abort();
    }
    if (url.origin === base && url.pathname === '/api/gestures') {
      url.searchParams.set('trackView', '0');
      return route.continue({ url: url.href });
    }
    return route.continue();
  });

  const page = await context.newPage();
  page.setDefaultTimeout(30000);
  page.on('pageerror', (error) => result.pageErrors.push(error.message));
  page.on('response', (response) => {
    const url = new URL(response.url());
    if (url.origin === base && response.status() >= 400 && /\.(js|css|woff2?)(?:$|\?)/.test(url.pathname)) {
      result.assetFailures.push({ path: url.pathname, status: response.status() });
    }
  });

  const board = base + '/guestbook/';
  await page.goto(board, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await expect(page.locator('.gb-gesture-row').first()).toBeVisible({ timeout: 45000 });
  await expect(page.locator('.gb-boost-track')).toHaveCount(3);
  result.visibleTopics = await page.locator('.gb-gesture-row').count();

  await page.evaluate(() => window.scrollTo({ top: 360, behavior: 'instant' }));
  const responsePromise = page.waitForResponse((response) => {
    const url = new URL(response.url());
    return url.pathname === '/api/gestures' && url.searchParams.get('id') === id;
  });
  const matchingRow = page.locator('.gb-gesture-row').first();
  if (id === 'pinned_welcome_official' && (await matchingRow.count())) {
    await matchingRow.click();
  } else {
    await page.goto(board + '#gesture-' + id, { waitUntil: 'domcontentloaded', timeout: 60000 });
  }
  const response = await responsePromise;
  assert.equal(response.status(), 200);
  const data = await response.json();
  assert.equal(data.gesture?.id, id);
  result.topic = {
    title: data.gesture.title,
    replies: data.subGestures.length,
    views: data.topicMap.viewsCount,
    links: data.relatedLinks.length,
    boosts: (data.boostsByGestureId?.[id] || []).map((b) => b.content),
  };

  if (id === 'pinned_welcome_official') {
    assert.ok(!data.gesture.message.includes('右侧时间轴滑块快速穿梭'), 'stale starter OP copy must be normalized');
    assert.ok(!data.gesture.message.includes('博客功能与内容格式指南'), 'fake starter ref must be stripped');
    assert.ok(data.gesture.message.includes('npm run pages:build && npx wrangler pages dev dist'));
    for (const r of data.subGestures) {
      if (r.id.startsWith('reply_floor_')) {
        assert.ok(!r.message.includes('长条百分比楼层滑块') && !r.message.includes('毛玻璃'), 'starter reply must not self-praise: ' + r.message);
      }
    }
  }
  for (const list of Object.values(data.boostsByGestureId || {})) {
    for (const b of list) {
      assert.ok(Array.from(b.content).length <= 16, 'Boost exceeds 16 chars: ' + b.content);
      if (b.id.startsWith('boost_detail_')) {
        assert.ok(!b.content.includes('毛玻璃'), 'starter boost must not self-praise: ' + b.content);
      }
    }
  }

  const op = page.locator('#floor-1');
  await expect(op.locator('.gd-floor-markdown')).toBeVisible({ timeout: 45000 });
  await expect(page.locator('.gd-zone1-title')).toHaveText(data.gesture.title);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(260);

  const screenshot = async (name) => {
    await page.evaluate(() => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    });
    await page.screenshot({ path: resolve(output, name + '.png'), animations: 'disabled' });
    result.screenshots.push(name + '.png');
  };

  const sizes = [
    [1920, 1080],
    [1440, 900],
    [1280, 800],
    [1150, 800],
    [1024, 768],
    [768, 1024],
    [390, 844],
    [360, 800],
  ];

  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height });
    await page.mouse.move(0, 0);
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    await page.waitForTimeout(80);

    const geometry = await page.evaluate(() => {
      const q = (s) => document.querySelector(s);
      const rect = (s) => q(s).getBoundingClientRect();
      const cs = (s) => getComputedStyle(q(s));
      const left = rect('.gd-zone1-title').x;
      const content = rect('#floor-1 .gd-floor-markdown').x;
      const shell = q('.gd-detail-shell');
      const tlBell = q('.gd-timeline-aside [aria-label*="订阅"]');
      const tlBellRect = tlBell ? tlBell.getBoundingClientRect() : null;
      const rightside = q('#rightside');
      const rightsideRect = rightside ? rightside.getBoundingClientRect() : null;
      const tlBellClearOfRightside =
        !tlBellRect ||
        !rightsideRect ||
        rightsideRect.width === 0 ||
        tlBellRect.right <= rightsideRect.left + 1 ||
        tlBellRect.bottom <= rightsideRect.top ||
        tlBellRect.top >= rightsideRect.bottom;
      const footer = q('.gd-topic-footer');

      return {
        overflow: document.documentElement.scrollWidth - innerWidth,
        topbarDeltaX: Math.abs(rect('.gd-topbar').x - left),
        backBtnDeltaX: Math.abs(rect('.gd-back-btn').x - left),
        leftAxisError: Math.max(
          ...['.gd-zone1-tags', '.gd-zone6-topic-map', '.gd-topic-footer', '#floor-1 .gd-avatar-rail'].map((s) =>
            Math.abs(rect(s).x - left),
          ),
        ),
        contentAxis: Math.round(content - left),
        navClearance: Math.round(rect('.gd-topbar').y - rect('#nav').bottom),
        veilBg: getComputedStyle(shell, '::before').backgroundImage,
        canvasBg: cs('.gd-reading-canvas').backgroundColor,
        gridGap: cs('.gd-detail-grid').columnGap || cs('.gd-detail-grid').gap,
        ruleColor: cs('.gd-zone6-topic-map').borderTopColor,
        tlTrackColor: getComputedStyle(q('.gd-tl-rail'), '::before').backgroundColor,
        tlDateColor: cs('.gd-tl-latest').color,
        tlTopSvgPaths: [...document.querySelectorAll('.gd-tl-top-btn svg path')].map((p) => p.getAttribute('d')),
        tlBellRight: tlBellRect ? Math.round(tlBellRect.right) : null,
        tlBellClearOfRightside,
        rightsideDisplay: rightside ? getComputedStyle(rightside).display : null,
        actionBarRightDelta: Math.abs(rect('#floor-1 .gd-zone4-action-bar').right - rect('#floor-1 .gd-floor-markdown').right),
        footerButtons: footer ? [...footer.querySelectorAll('button')].map((b) => b.textContent.trim()) : [],
      };
    });

    assert.equal(geometry.overflow, 0, JSON.stringify(geometry));
    assert.ok(geometry.topbarDeltaX <= 0.5 && geometry.backBtnDeltaX <= 0.5, JSON.stringify(geometry));
    assert.ok(geometry.leftAxisError <= 0.5, JSON.stringify(geometry));
    assert.ok(geometry.navClearance >= 16, JSON.stringify(geometry));
    assert.ok(geometry.veilBg.includes('rgba(5, 7, 11, 0.06)') && geometry.veilBg.includes('rgba(5, 7, 11, 0.8)'));
    assert.equal(geometry.canvasBg, 'rgba(0, 0, 0, 0)');
    assert.equal(geometry.ruleColor, 'rgba(255, 255, 255, 0.12)');
    assert.equal(geometry.tlTrackColor, 'rgba(56, 189, 248, 0.36)');
    assert.equal(geometry.tlDateColor, 'rgb(156, 163, 175)');
    assert.deepEqual(geometry.tlTopSvgPaths, ['M4.25 3.25H15.75', 'M5.5 11.25 10 6.75l4.5 4.5', 'M10 7.25v9.5']);
    assert.deepEqual(geometry.footerButtons, ['分享', '书签', '追踪', '回复']);

    if (width > 768) {
      assert.equal(geometry.contentAxis, 56);
      assert.equal(geometry.gridGap, '32px');
      assert.ok(geometry.tlBellRight <= width - 8, JSON.stringify(geometry));
      assert.equal(geometry.tlBellClearOfRightside, true, JSON.stringify(geometry));
      if (geometry.rightsideDisplay) assert.notEqual(geometry.rightsideDisplay, 'none');
    } else {
      assert.equal(geometry.contentAxis, 0);
      assert.ok(geometry.actionBarRightDelta <= 0.5, JSON.stringify(geometry));
      if (geometry.rightsideDisplay) assert.equal(geometry.rightsideDisplay, 'none');
    }

    result.viewports.push({ width, height, ...geometry });
    if ([1440, 1024, 390].includes(width)) await screenshot('dark-' + width);
  }
  result.interactions.push('Dark mode verified across 8 viewports including 1150px, 1024px & 390px');

  // Verify 1-to-N non-recursive jump & 1-to-1 upward flat stacking on live data
  await page.setViewportSize({ width: 1440, height: 900 });
  const childrenToggle = op.locator('.gd-direct-replies-btn');
  if (await childrenToggle.count()) {
    await childrenToggle.click();
    const childrenCtx = op.locator('.gd-reply-context.is-children');
    await expect(childrenCtx).toBeVisible();
    assert.equal(await page.locator('.gd-reply-context .gd-reply-context').count(), 0);
    await childrenCtx.scrollIntoViewIfNeeded();
    await screenshot('bidirectional-children');
    await op.getByLabel('收起直接回复', { exact: true }).click();
    await expect(childrenCtx).toHaveCount(0);
    result.interactions.push('1-to-N depth-1 direct replies verified');
  }

  const parentToggle = page.locator('.is-sub-floor .gd-reply-target-pill').first();
  if (await parentToggle.count()) {
    await parentToggle.click();
    const parent = page.locator('.gd-reply-context.is-parent');
    await expect(parent).toBeVisible();
    assert.equal(await page.locator('.gd-reply-context .gd-reply-context').count(), 0);
    await parent.scrollIntoViewIfNeeded();
    await screenshot('bidirectional-parent');
    await parent.locator('.gd-context-parent-collapse').click();
    await expect(parent).toHaveCount(0);
    result.interactions.push('1-to-1 flat vertical parent stack verified');
  }

  // Light theme verification
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await page.locator('#nav-theme-toggle a').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.evaluate(() => document.querySelectorAll('.snackbar-container').forEach((el) => el.remove()));
  await page.waitForTimeout(300);

  const lightMetrics = await page.evaluate(() => ({
    veilContent: getComputedStyle(document.querySelector('.gd-detail-shell'), '::before').content,
    canvasBg: getComputedStyle(document.querySelector('.gd-reading-canvas')).backgroundColor,
    titleColor: getComputedStyle(document.querySelector('.gd-zone1-title')).color,
    bodyColor: getComputedStyle(document.querySelector('#floor-1 .gd-floor-markdown')).color,
    tlTrackColor: getComputedStyle(document.querySelector('.gd-tl-rail'), '::before').backgroundColor,
  }));
  assert.equal(lightMetrics.veilContent, 'none');
  assert.equal(lightMetrics.canvasBg, 'rgba(0, 0, 0, 0)');
  assert.equal(lightMetrics.titleColor, 'rgb(15, 23, 42)');
  assert.equal(lightMetrics.bodyColor, 'rgb(15, 23, 42)');
  assert.equal(lightMetrics.tlTrackColor, 'rgba(37, 99, 235, 0.3)');
  await screenshot('light-1440');

  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await page.waitForTimeout(80);
  await screenshot('light-390');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
  assert.equal(await page.locator('#rightside').evaluate((el) => getComputedStyle(el).display), 'none');

  await page.locator('.gd-back-btn').click();
  await expect(page.locator('.gb-gesture-row').first()).toBeVisible({ timeout: 45000 });
  assert.notEqual(await page.locator('#rightside').evaluate((el) => getComputedStyle(el).display), 'none');

  result.baselineHydrationWarnings = result.pageErrors.filter((error) => error.startsWith('Minified React error #418;'));
  assert.deepEqual(
    result.pageErrors.filter((error) => !result.baselineHydrationWarnings.includes(error)),
    [],
  );
  assert.deepEqual(result.assetFailures, []);
  result.ok = true;
  console.log('PASS', JSON.stringify(result.topic), JSON.stringify(result.interactions));
} catch (error) {
  result.ok = false;
  result.error = error.stack;
  throw error;
} finally {
  await writeFile(resolve(output, 'acceptance.json'), JSON.stringify(result, null, 2) + '\n');
  await browser.close();
}
