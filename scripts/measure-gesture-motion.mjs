import { chromium, expect } from '@playwright/test';

const base = 'http://127.0.0.1:' + Number(process.env.GESTURE_PORT || 55836);
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1.5 });
  await page.route('**/*', route => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
  await page.goto(base + '/guestbook/#gesture-' + (process.env.GESTURE_THREAD || 'v2_markdown'));
  await expect(page.locator('[data-detail-loaded]')).toBeVisible({ timeout: 20000 });
  await page.evaluate(async () => {
    await document.fonts.ready;
    const rect = Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect = function () {
      if (this.hasAttribute('data-floor-index')) window.reads++;
      return rect.call(this);
    };
    const save = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key.startsWith('gesture-reply-draft')) window.writes++;
      return save.call(this, key, value);
    };
    window.sample = async (name, frames) => {
      const times = [];
      const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
      let last = await frame();
      window.reads = window.writes = 0;
      const editor = document.querySelector('.gd-reply-textarea');
      const setValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
      const initial = '### Example\n\nA **long** message with [link](/) and `code`.\n\n'.repeat(64);
      for (let i = 0; i < frames; i++) {
        if (name === 'scroll') scrollTo({ top: i * 22, behavior: 'instant' });
        if (name === 'type') {
          setValue.call(editor, initial + 'x'.repeat(i));
          editor.dispatchEvent(new Event('input', { bubbles: true }));
        }
        const t = await frame();
        times.push(t - last);
        last = t;
      }
      times.sort((a,b) => a-b);
      return { name, frames, p95ms: +times[Math.ceil(frames*.95)-1].toFixed(1),
        over25ms: times.filter(t=>t>25).length, reads: window.reads, writes: window.writes };
    };
  });
  if (process.env.BACKGROUND) await page.evaluate(bg => { document.documentElement.dataset.background = bg; }, process.env.BACKGROUND);
  if (process.env.MOTION_CSS) await page.addStyleTag({ content: process.env.MOTION_CSS });
  if (process.env.MOTION_SCREEN) await page.screenshot({path: process.env.MOTION_SCREEN});
  await page.waitForTimeout(700);
  console.log(base, await page.evaluate(() => [document.documentElement.dataset.background, document.querySelectorAll('[data-floor-index]').length]));
  const sample = async name => console.log(JSON.stringify(await page.evaluate(n => window.sample(n, 90), name)));
  await sample('idle');
  await sample('scroll');
  const rail = page.locator('.gd-tl-rail');
  const rect = await rail.boundingBox();
  await page.mouse.move(rect.x+10, rect.y+2);
  await page.evaluate(() => { window.reads = 0; });
  await page.mouse.down();
  await page.mouse.move(rect.x+10, rect.y+rect.height-2, {steps:60});
  await page.mouse.up();
  console.log('drag 60 steps', await page.evaluate(() => ({ reads: window.reads, floor: document.querySelector('.gd-tl-rail').getAttribute('aria-valuenow') })));
  await page.locator('#floor-1 .is-reply-primary').click();
  await expect(page.locator('.gd-reply-textarea')).toBeFocused();
  await sample('type');
  await page.waitForTimeout(450);
  await expect(page.locator('.gd-reply-preview')).toContainText('x'.repeat(89));
  await page.getByTitle('关闭并保留草稿').click();
  await page.locator('#floor-1 .is-reply-primary').click();
  await expect(page.locator('.gd-reply-textarea')).toHaveValue(/x{89}$/);
} finally {
  await browser.close();
}
