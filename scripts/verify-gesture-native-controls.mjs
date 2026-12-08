import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { withGuestbook } from './guestbook-test-server.mjs';
import { expect } from '@playwright/test';

const phase = process.env.GESTURE_PHASE || 'after';
const out = `reports/gesture-reading-v2/${phase}`;
await mkdir(out, { recursive: true });
const results = [];
await withGuestbook(async ({ page, base, add, errors }) => {
  await add('native_probe', '原站导航点击区域核对。\n\n'.repeat(30), { title: '本地导航检查' });
  for (const width of [360, 390, 1440]) {
    await page.setViewportSize({ width, height: width < 768 ? 844 : 900 });
    await page.goto(base + '/guestbook/#gesture-native_probe');
    await expect(page.locator('[data-detail-loaded]')).toBeVisible();
    for (const position of ['top', 'scrolled']) {
      await page.evaluate(position => scrollTo({ top: position === 'top' ? 0 : 500, behavior: 'instant' }), position);
      await page.waitForTimeout(250);
      const result = await page.locator('#search-button a').evaluate(anchor => {
        const r = anchor.getBoundingClientRect();
        const brand = document.getElementById('site-name');
        const brandRect = brand.getBoundingClientRect();
        const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        const brandHit = document.elementFromPoint(brandRect.x + brandRect.width / 2, brandRect.y + brandRect.height / 2);
        return {
          searchBounds: { x: r.x, y: r.y, width: r.width, height: r.height },
          clickableAtCenter: anchor === hit || anchor.contains(hit),
          brandClickable: brand === brandHit || brand.contains(brandHit),
          interceptedBy: hit?.closest('a, button')?.id || hit?.tagName,
        };
      });
      results.push({ width, position, ...result });
      if (width < 768) {
        await page.screenshot({ path: `${out}/native-header-${width}-${position}.png`, animations: 'disabled' });
      }
      if (phase === 'after') {
        assert.ok(result.clickableAtCenter && result.brandClickable, JSON.stringify({ width, position, ...result }));
        await page.locator('#search-button a').click();
        await expect(page.locator('#local-search')).toHaveClass(/show/);
        await page.locator('#local-search .search-dialog__head button').click();
        await expect(page.locator('#local-search')).not.toHaveClass(/show/);
      }
    }
  }
  assert.deepEqual(errors.filter(message => !message.startsWith('Minified React error #418;')), []);
});
await writeFile(`${out}/native-controls.json`, JSON.stringify({ phase, results }, null, 2) + '\n');
console.log(JSON.stringify({ phase, results }));
