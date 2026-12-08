import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect } from '@playwright/test';
import { withGuestbook } from './guestbook-test-server.mjs';

const fixture = JSON.parse(await readFile(
  new URL('../reports/gesture-reading-v2/baseline/welcome-source.json', import.meta.url),
  'utf8',
));
const screenshotDir = process.env.GESTURE_TARGET_SCREENSHOTS;
if (screenshotDir) await mkdir(screenshotDir, { recursive: true });

async function assertTargets(scope, viewport) {
  const sizes = await scope.evaluateAll((elements) => elements
    .filter((element) => element.checkVisibility({ visibilityProperty: true }))
    .map((element) => {
      const { width, height } = element.getBoundingClientRect();
      return { control: element.getAttribute('aria-label') || element.className, width, height };
    }));
  assert.ok(sizes.length, 'The control group is visible');
  assert.deepEqual(sizes.filter(({ width, height }) => width < 43.99 || height < 43.99), [], viewport);
  return sizes.length;
}

async function clickNearEdge(control, method = 'click') {
  await control.scrollIntoViewIfNeeded();
  const bounds = await control.boundingBox();
  assert.ok(bounds);
  await control[method]({ position: { x: bounds.width - 6, y: bounds.height / 2 } });
}

await withGuestbook(async ({ page, ctx, base, add, errors }) => {
  for (const post of [fixture.gesture, ...fixture.subGestures]) {
    await add(post.id, post.message, {
      title: post.title,
      tags: JSON.stringify(post.tags),
      parent_id: post.parentId,
      reply_to_id: post.replyToId,
      quote_id: post.quoteId,
      quote_source: post.quote ? JSON.stringify(post.quote) : null,
      author_id: post.authorId,
      author_name: post.authorName,
      likes_count: post.likesCount,
      reactions: JSON.stringify(post.reactions),
      created_at: post.createdAt,
      updated_at: post.updatedAt,
    });
  }

  const url = base + '/guestbook/#gesture-' + fixture.gesture.id;
  await page.goto(url);
  await expect(page.locator('[data-detail-loaded]')).toBeVisible();
  await expect(page.locator('.gd-quote-card').first()).toBeVisible();

  const reaction = page.locator('#floor-1 .gd-heart-trigger-btn');
  const reply = page.locator('#floor-1 .gd-icon-btn.is-reply-primary');
  const directReplies = page.locator('#floor-1 .gd-direct-replies-btn');
  const floorActions = [
    '.gd-heart-trigger-btn',
    '[aria-label="复制贴文锚点链接"]',
    '[aria-label="发送 Boost 短评"]',
    '.is-reply-primary',
  ];
  for (const width of [320, 360, 390, 768, 769, 920, 1024, 1180, 1181, 1440, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    const count = await assertTargets(page.locator('.gd-detail-root :is(button, summary, [role="slider"])'), String(width));
    await expect(reaction).toHaveCSS('width', '44px');
    await expect(reaction.locator('svg')).toHaveCSS('width', '17px');
    await expect(reaction).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    await expect(reply.locator('svg')).toHaveCSS('width', '17px');
    await expect(reply).toHaveCSS('font-size', '15px');
    await expect(reply).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    await expect(directReplies).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    await expect(page.locator('.gd-summary-toggle')).toHaveCSS('border-top-style', 'solid');
    const columns = await page.evaluate((selectors) => ['#floor-1', '#floor-2'].map((floor) => selectors.map((selector) => {
      const element = document.querySelector(floor + ' .gd-zone4-right ' + selector);
      const { x, y, width, height } = element.getBoundingClientRect();
      return { x, y, width, height };
    })), floorActions);
    for (const row of columns) {
      assert.ok(row.every((action) => action.y === row[0].y && action.height === 44), 'Post actions share one row');
      assert.equal(row[1].x - row[0].x, 44);
      assert.equal(row[2].x - row[1].x, 44);
      assert.equal(row[3].x - row[2].x, 88);
    }
    assert.deepEqual(columns[0].map(({ x, width }) => [x, width]), columns[1].map(({ x, width }) => [x, width]));
    const layout = await page.evaluate(() => {
      const viewport = document.documentElement.clientWidth;
      const bounds = (selector) => document.querySelector(selector).getBoundingClientRect();
      const prose = bounds('.gd-reading-canvas');
      const topbar = bounds('.gd-topbar');
      const title = bounds('.gd-zone1-title');
      const timeline = bounds('.gd-timeline-aside');
      return {
        viewport,
        left: prose.left,
        right: viewport - prose.right,
        titleLeft: title.left,
        topbarLeft: topbar.left,
        timelineLeft: timeline.left,
        timelineRight: timeline.right,
        timelineVisible: timeline.width > 0,
        overflow: document.documentElement.scrollWidth - viewport,
      };
    });
    assert.ok(Math.abs(layout.left - layout.right) <= 1, JSON.stringify(layout));
    assert.equal(layout.topbarLeft, layout.titleLeft);
    assert.equal(layout.timelineVisible, width > 768);
    if (layout.timelineVisible) {
      assert.ok(layout.timelineLeft > layout.viewport - layout.right);
      assert.ok(layout.timelineRight < layout.viewport);
    }
    assert.equal(layout.overflow, 0);
    console.log(width + 'px: centered reader with aligned floor columns and ' + count + ' touch targets at least 44 × 44');
  }

  for (const theme of ['light', 'dark']) {
    await page.evaluate((theme) => {
      document.documentElement.dataset.theme = theme;
      localStorage.setItem('shijianus-theme', theme);
      window.dispatchEvent(new CustomEvent('shijianus:themechange', { detail: theme }));
    }, theme);
    if (screenshotDir) {
      await page.locator('#floor-1').evaluate((floor) => floor.scrollIntoView({ block: 'center', behavior: 'instant' }));
      await page.screenshot({ path: join(screenshotDir, 'desktop-' + theme + '.png'), animations: 'disabled' });
    }
  }

  const progress = page.locator('.gd-tl-readout summary');
  await clickNearEdge(progress);
  await expect(page.getByRole('spinbutton', { name: '目标楼层' })).toBeVisible();
  await clickNearEdge(progress);

  await reaction.focus();
  await page.keyboard.press('Enter');
  const picker = page.locator('.gd-popover-panel');
  await expect(picker).toBeVisible();
  await assertTargets(picker.locator('button'), 'reaction picker');
  await page.keyboard.press('Escape');
  await expect(reaction).toBeFocused();
  await expect(reaction).toHaveCSS('outline-style', 'solid');

  const mobile = await page.context().browser().newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  await mobile.route('**/*', (route) =>
    new URL(route.request().url()).origin === base ? route.continue() : route.abort(),
  );
  const phone = await mobile.newPage();
  phone.setDefaultTimeout(7000);
  await phone.goto(url);
  await expect(phone.locator('[data-detail-loaded]')).toBeVisible();
  if (screenshotDir) {
    await phone.locator('#floor-1').evaluate((floor) => floor.scrollIntoView({ block: 'center', behavior: 'instant' }));
    await phone.screenshot({ path: join(screenshotDir, 'mobile.png'), animations: 'disabled' });
  }
  await clickNearEdge(phone.locator('#floor-1 .gd-heart-trigger-btn'), 'tap');
  await expect(phone.locator('.gd-popover-panel')).toBeVisible();
  await phone.keyboard.press('Escape');
  await clickNearEdge(phone.locator('.gd-mobile-tl-pill'), 'tap');
  const drawer = phone.locator('.gd-mobile-tl-sheet');
  await expect(drawer).toBeVisible();
  await assertTargets(drawer.locator('button, input, [role="slider"]'), 'mobile timeline');
  await clickNearEdge(drawer.getByRole('button', { name: '关闭楼层导航' }), 'tap');
  await expect(drawer).toHaveCount(0);
  await clickNearEdge(phone.locator('#floor-1 .gd-icon-btn.is-reply-primary'), 'tap');
  await expect(phone.locator('.gd-reply-textarea')).toBeFocused();
  await clickNearEdge(phone.locator('.gd-back-btn'), 'tap');
  await expect(phone.locator('.gb-nav-bar')).toBeVisible();
  await assertTargets(phone.locator('.gb-nav-bar button, .gb-bookmark-toggle'), 'mobile board');
  await clickNearEdge(phone.locator('.gb-dim-dropdown-btn'), 'tap');
  const choices = phone.locator('.gb-scrollable-dropdown');
  await assertTargets(choices.getByRole('option'), 'mobile board filters');
  await clickNearEdge(choices.getByRole('option', { name: /技术探讨/ }), 'tap');
  await expect(phone.locator('.gb-dim-value')).toHaveText('技术探讨');
  await clickNearEdge(phone.getByRole('button', { name: '发布留言' }).first(), 'tap');
  const composer = phone.locator('.gb-floating-composer');
  await expect(composer).toBeVisible();
  await expect(composer).toHaveCSS('transform', 'none');
  await assertTargets(composer.locator('button'), 'mobile publisher');
  assert.equal(await phone.evaluate(() => document.documentElement.scrollWidth), 390);
  await mobile.close();

  assert.deepEqual(errors.filter((error) => !error.startsWith('Minified React error #418;')), []);
  console.log('PASS: hit areas, mouse and touch edge clicks, keyboard focus, timeline, mobile filters and publisher');
});
