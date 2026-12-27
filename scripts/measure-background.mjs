// Compare the same dark page with and without the star layer. Never use
// canvas clears as a proxy for page fps: the off case has no canvas.
export async function measureBackground(page, compare) {
  await page.evaluate(() => document.fonts.ready);
  const modes = compare ? ['universe', 'clean', 'clean', 'universe'] : ['clean', 'clean'];
  const samples = [];
  for (const mode of modes) {
    if (compare) await page.evaluate((value) => { document.documentElement.dataset.background = value; }, mode);
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    await page.waitForTimeout(1000);
    samples.push(await page.evaluate(async () => {
      const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
      const distance = Math.min(1200, document.documentElement.scrollHeight - innerHeight);
      const sample = async (scroll) => {
        const gaps = [];
        const frames = window.__engineFrames || 0;
        let prev = await frame();
        const start = prev;
        for (let i = 1; i <= 120; i++) {
          if (scroll) window.scrollTo({ top: distance * (1 - Math.abs(i / 60 - 1)), behavior: 'instant' });
          const now = await frame();
          gaps.push(now - prev);
          prev = now;
        }
        gaps.sort((a, b) => a - b);
        return {
          fps: +(gaps.length * 1000 / (prev - start)).toFixed(1),
          p95ms: +gaps[Math.ceil(gaps.length * .95) - 1].toFixed(1),
          over25ms: gaps.filter((ms) => ms > 25).length,
          over50ms: gaps.filter((ms) => ms > 50).length,
          starFrames: (window.__engineFrames || 0) - frames,
        };
      };
      return {
        mode: document.documentElement.dataset.background,
        theme: document.documentElement.dataset.theme,
        distance,
        idle: await sample(false),
        scroll: await sample(true),
      };
    }));
  }
  return samples;
}
