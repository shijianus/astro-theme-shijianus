#!/usr/bin/env node
/**
 * 深色星空对比：安知鱼博客（线上） vs 本站 —— 同一套仪器、同一视口、同一时长，结论并排。
 *
 * 四个对象：
 *   anzhiyu-live        安知鱼线上站点（hexo.anheyu.com），切到 dark
 *   ours                本站真实页面，深色 + 深空星海
 *   anzhiyu-engine      只装安知鱼 dark.js 的空白页（量引擎本身的开销）
 *   ours-engine         只装本站星空引擎的空白页（同上）
 *
 * 每个对象都量：画布层级 / 可见星数与四象限疏密 / 逐星速度向量（朝右上比例、仰角、速度）/
 * 流星（每 3600 帧 = 60fps 下一分钟出现几颗、同屏数、单颗时长）/ 引擎帧率 / 截图与轨迹合成图。
 * 流星频率按"帧"折算，而不是按真实秒：两边页面轻重不同，帧率可能差很多，按秒比不公平。
 * 浏览器用真实显卡（GPU_ARGS）启动；每个对象都先渲染满 SETTLE_FRAMES 帧再量。
 *
 * 用法：
 *   node scripts/compare-starry-sky.mjs --ours http://127.0.0.1:4399 --out ../artifacts/starry-universe-v2/compare
 *        [--live https://hexo.anheyu.com/] [--settle-frames 1800] [--settle-timeout 240]
 */
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { transformSync } from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const argv = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = argv.indexOf(name);
  return i >= 0 && argv[i + 1] != null ? argv[i + 1] : fallback;
};
const OURS = arg('--ours', 'http://127.0.0.1:4399').replace(/\/$/, '');
const LIVE = arg('--live', 'https://hexo.anheyu.com/');
const OUT = path.resolve(arg('--out', path.join(ROOT, 'scratch', 'starry-compare')));
// 两边都渲染满这么多帧再量（= 60fps 下 30 秒）：页面轻重不同时帧率差很多，按"秒"等不公平，按"帧"等才是在同一进度上对比
const SETTLE_FRAMES = Number(arg('--settle-frames', '1800'));
const SETTLE_TIMEOUT = Number(arg('--settle-timeout', '240')) * 1000;
// 用真实显卡而不是软件渲染：无头浏览器默认走 SwiftShader，重页面会掉到几帧，量出来的帧率没有参考价值
const GPU_ARGS = ['--enable-gpu', '--use-angle=d3d11', '--ignore-gpu-blocklist'];
const VIEWPORT = { width: 1440, height: 900 };
const FAINT = 6;
const TOL = {
  // "与安知鱼一致"的允许偏差（同一台仪器、同一视口）
  upRightShareMin: 0.95,
  medianAngleDeg: 6,
  angleTailDeg: 8,
  speedRatio: [0.75, 1.33],
  meteorRateRatio: [0.5, 2.0],
};

fs.mkdirSync(OUT, { recursive: true });

const pct = (values, p) => {
  if (!values.length) return null;
  const s = values.slice().sort((a, b) => a - b);
  return Number(s[Math.min(s.length - 1, Math.floor(p * (s.length - 1)))].toFixed(2));
};

/* 仪器：数引擎自己的渲染帧（clearRect），并记录每一帧画了几个流星光核（r=1.5 的圆；巨星是 r=2） */
async function instrument(page) {
  await page.evaluate(() => {
    if (window.__skyInstr) return;
    const instr = (window.__skyInstr = { frames: [], heads: 0 });
    const proto = CanvasRenderingContext2D.prototype;
    if (!proto.__skyPatched) {
      proto.__skyPatched = true;
      const arc = proto.arc;
      proto.arc = function (x, y, r, ...rest) {
        if (r === 1.5 && this.canvas && this.canvas.id === 'universe') instr.heads++;
        return arc.call(this, x, y, r, ...rest);
      };
    }
    const ctx = document.getElementById('universe').getContext('2d');
    const clearRect = ctx.clearRect;
    ctx.clearRect = function (...a) {
      instr.frames.push([Math.round(performance.now()), instr.heads]);
      instr.heads = 0;
      return clearRect.apply(this, a);
    };
  });
}
const frameCount = (page) => page.evaluate(() => window.__skyInstr.frames.length);

async function engineFps(page) {
  const c0 = await frameCount(page);
  await page.waitForTimeout(2000);
  return ((await frameCount(page)) - c0) / 2;
}

/* 页面整体帧率（requestAnimationFrame，与星空无关的页面动画也算在内） */
async function pageFps(page) {
  return page.evaluate(
    () =>
      new Promise((resolve) => {
        let n = 0;
        const t0 = performance.now();
        const tick = () => {
          n++;
          if (performance.now() - t0 < 2000) requestAnimationFrame(tick);
          else resolve(Number((n / ((performance.now() - t0) / 1000)).toFixed(1)));
        };
        requestAnimationFrame(tick);
      }),
  );
}

/* 星心（连通域）：[x, y, 像素数, 峰值 alpha] */
async function sample(page) {
  return page.evaluate(
    (FAINT) => {
      const c = document.getElementById('universe');
      const w = c.width;
      const h = c.height;
      const d = c.getContext('2d').getImageData(0, 0, w, h).data;
      const n = w * h;
      const mask = new Uint8Array(n);
      const seen = new Uint8Array(n);
      let faintPx = 0;
      for (let i = 0; i < n; i++) {
        if (d[i * 4 + 3] >= FAINT) {
          mask[i] = 1;
          faintPx++;
        }
      }
      const stack = new Int32Array(faintPx + 1);
      const cores = [];
      for (let i = 0; i < n; i++) {
        if (!mask[i] || seen[i]) continue;
        let top = 0;
        stack[top++] = i;
        seen[i] = 1;
        let sx = 0;
        let sy = 0;
        let cnt = 0;
        let maxAlpha = 0;
        while (top) {
          const p = stack[--top];
          const x = p % w;
          const y = (p - x) / w;
          const a = d[p * 4 + 3];
          if (a > maxAlpha) maxAlpha = a;
          sx += x;
          sy += y;
          cnt++;
          for (let oy = -1; oy <= 1; oy++) {
            const yy = y + oy;
            if (yy < 0 || yy >= h) continue;
            for (let ox = -1; ox <= 1; ox++) {
              const xx = x + ox;
              if (xx < 0 || xx >= w) continue;
              const q = yy * w + xx;
              if (mask[q] && !seen[q]) {
                seen[q] = 1;
                stack[top++] = q;
              }
            }
          }
        }
        cores.push([sx / cnt, sy / cnt, cnt, maxAlpha]);
      }
      return { w, h, cores };
    },
    FAINT,
  );
}

/* 三帧恒速追踪：A→B 与 B→C 位移一致才算一颗普通星的速度向量（流星太快，落不进搜索半径） */
async function track(page, gapMs, dpr = 1) {
  const c0 = await frameCount(page);
  const a = await sample(page);
  await page.waitForTimeout(gapMs);
  const c1 = await frameCount(page);
  const b = await sample(page);
  await page.waitForTimeout(gapMs);
  const c2 = await frameCount(page);
  const c = await sample(page);
  const f = ((c1 - c0) + (c2 - c1)) / 2;
  const radius = (0.5 * f + 2) * dpr; // 普通星每帧位移 ≤ sqrt(0.4² + 0.3²) = 0.5 px
  const tol = Math.max(3, 0.05 * f) * dpr;
  const vectors = [];
  for (const [ax, ay, size, alpha] of a.cores) {
    if (size > 16 * dpr * dpr || alpha < 40) continue;
    let best = null;
    for (const [bx, by] of b.cores) {
      const dx = bx - ax;
      const dy = by - ay;
      if (dx * dx + dy * dy > radius * radius) continue;
      const px = 2 * bx - ax;
      const py = 2 * by - ay;
      for (const [cx, cy] of c.cores) {
        const ex = cx - px;
        const ey = cy - py;
        if (Math.abs(ex) <= tol && Math.abs(ey) <= tol && (!best || ex * ex + ey * ey < best.err)) best = { dx, dy, err: ex * ex + ey * ey };
      }
    }
    // 画布像素 / 帧（两边都是 DPR 1，即 CSS px）
    if (best) vectors.push([best.dx / f, best.dy / f]);
  }
  const quads = { BL: 0, TL: 0, BR: 0, TR: 0 };
  for (const [x, y] of a.cores) quads[x < a.w / 2 ? (y >= a.h / 2 ? 'BL' : 'TL') : y >= a.h / 2 ? 'BR' : 'TR']++;
  return { f: Number(f.toFixed(1)), gapMs, stars: a.cores.length, quads, vectors };
}

function skyStats(t) {
  const v = t.vectors;
  const upRight = v.filter(([dx, dy]) => dx > 0 && dy < 0);
  const angles = upRight.map(([dx, dy]) => (Math.atan2(-dy, dx) * 180) / Math.PI);
  const speeds = v.map(([dx, dy]) => Math.hypot(dx, dy));
  const q = t.quads;
  const total = q.BL + q.TL + q.BR + q.TR || 1;
  return {
    framesPerGap: t.f,
    starsVisible: t.stars,
    tracked: v.length,
    upRightShare: v.length ? Number((upRight.length / v.length).toFixed(3)) : null,
    angleDeg: { p5: pct(angles, 0.05), p50: pct(angles, 0.5), p95: pct(angles, 0.95) },
    speedPxPerFrame: { p5: pct(speeds, 0.05), p50: pct(speeds, 0.5), p95: pct(speeds, 0.95) },
    quadrantShare: { BL: Number((q.BL / total).toFixed(3)), TL: Number((q.TL / total).toFixed(3)), BR: Number((q.BR / total).toFixed(3)), TR: Number((q.TR / total).toFixed(3)) },
  };
}

/* 流星：从"每帧光核数"序列里数出出现次数、同屏数、单颗时长 */
function meteorStats(frames, sinceMs, untilMs) {
  const series = frames.filter(([t]) => t >= sinceMs && t <= untilMs);
  if (series.length < 2) return { frames: series.length };
  let spawns = 0;
  let concurrent = 0;
  for (let i = 1; i < series.length; i++) {
    spawns += Math.max(0, series[i][1] - series[i - 1][1]);
    concurrent += series[i][1];
  }
  return {
    frames: series.length,
    per3600Frames: Number(((spawns / (series.length - 1)) * 3600).toFixed(1)), // 60fps 下一分钟出现几颗
    concurrentAvg: Number((concurrent / series.length).toFixed(2)),
    concurrentMax: Math.max(...series.map(([, k]) => k)),
    durationFramesAvg: spawns ? Math.round(concurrent / spawns) : null,
  };
}

async function canvasFacts(page) {
  return page.evaluate(() => {
    const c = document.getElementById('universe');
    const cs = getComputedStyle(c);
    return {
      theme: document.documentElement.getAttribute('data-theme'),
      background: document.documentElement.getAttribute('data-background'),
      position: cs.position,
      display: cs.display,
      zIndex: cs.zIndex,
      pointerEvents: cs.pointerEvents,
      cssSize: `${Math.round(c.getBoundingClientRect().width)}x${Math.round(c.getBoundingClientRect().height)}`,
      pixelSize: `${c.width}x${c.height}`,
      viewport: `${innerWidth}x${innerHeight}@${devicePixelRatio}`,
    };
  });
}

async function trailComposite(page, file, steps, stepMs) {
  await page.evaluate(() => {
    const c = document.getElementById('universe');
    const o = document.createElement('canvas');
    o.width = c.width;
    o.height = c.height;
    const x = o.getContext('2d');
    x.globalCompositeOperation = 'lighter';
    window.__trail = { c, o, x };
  });
  for (let i = 0; i < steps; i++) {
    await page.evaluate(() => window.__trail.x.drawImage(window.__trail.c, 0, 0));
    await page.waitForTimeout(stepMs);
  }
  const dataUrl = await page.evaluate(() => {
    const t = window.__trail;
    const f = document.createElement('canvas');
    f.width = t.c.width;
    f.height = t.c.height;
    const fx = f.getContext('2d');
    fx.fillStyle = '#000';
    fx.fillRect(0, 0, f.width, f.height);
    fx.drawImage(t.o, 0, 0);
    delete window.__trail;
    return f.toDataURL('image/png');
  });
  fs.writeFileSync(file, Buffer.from(dataUrl.split(',')[1], 'base64'));
}

async function observe(browser, name, { url, html, darkByAttribute, note }) {
  const ctx = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: 1, locale: 'zh-CN' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 200)));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console: ${m.text().slice(0, 160)}`);
  });
  if (name === 'ours') {
    await ctx.addInitScript(() => {
      localStorage.setItem('shijianus-theme', 'dark');
      localStorage.setItem('shijianus-background', 'universe');
      localStorage.setItem('shijianus-background-source', 'manual');
    });
  }
  const result = { name, url: url || '(空白页)', note, errors: [] };
  let ok = true;
  try {
    if (url) await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 90000 });
    else await page.setContent(html);
    await page.waitForFunction(() => !!document.getElementById('universe'), null, { timeout: 30000 });
    if (darkByAttribute) await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
    // 开发服务器在依赖重新优化期间加载的页面会水合失败（@vitejs/plugin-react can't detect preamble），
    // 整段布局脚本不执行，星空画布停在默认的 300×150。检测到这种"没起来"就重新加载，最多 6 次。
    result.reloads = 0;
    for (let attempt = 0; attempt < 6; attempt++) {
      const ready = await page
        .waitForFunction(() => {
          const c = document.getElementById('universe');
          return !!c && c.width === innerWidth && c.height === innerHeight;
        }, null, { timeout: 25000 })
        .then(() => true)
        .catch(() => false);
      if (ready) break;
      if (!url) break;
      result.reloads++;
      await page.reload({ waitUntil: 'domcontentloaded', timeout: 90000 });
      if (darkByAttribute) await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
    }
    if (result.reloads >= 6) throw new Error('页面反复水合失败（星空画布始终未初始化），放弃测量');
    await instrument(page);
    const t0 = await page.evaluate(() => Math.round(performance.now()));
    // 渲染满 SETTLE_FRAMES 帧再量（超时则按实际帧数继续，并记录在案）
    const settleT0 = Date.now();
    while ((await frameCount(page)) < SETTLE_FRAMES && Date.now() - settleT0 < SETTLE_TIMEOUT) await page.waitForTimeout(500);
    result.settleFrames = await frameCount(page);
    result.settleSec = Number(((Date.now() - settleT0) / 1000).toFixed(1));
    result.facts = await canvasFacts(page);
    result.engineFps = Number((await engineFps(page)).toFixed(1));
    result.pageFps = await pageFps(page);
    const gapMs = Math.min(20000, Math.max(1200, Math.round((60 / Math.max(result.engineFps, 0.5)) * 1000)));
    result.sky = skyStats(await track(page, gapMs));
    await page.screenshot({ path: path.join(OUT, `${name}-screen.png`) });
    await trailComposite(page, path.join(OUT, `${name}-trails.png`), 30, Math.min(1000, Math.max(66, Math.round(1500 / Math.max(result.engineFps, 1)))));
    const until = await page.evaluate(() => Math.round(performance.now()));
    result.meteors = meteorStats(await page.evaluate(() => window.__skyInstr.frames), t0, until);
    result.observedFrames = await frameCount(page);
    result.observedSec = Number(((until - t0) / 1000).toFixed(1));
    result.themeAtEnd = await page.evaluate(() => document.documentElement.getAttribute('data-theme'));
  } catch (err) {
    ok = false;
    errors.push(`observe: ${String(err).slice(0, 240)}`);
  }
  result.ok = ok;
  // 只保留与星空有关 / 致命的错误；页面自身的业务报错（接口 404 等）不混进来
  result.errors = errors.filter((e) => /observe:|preamble|starry|universe/i.test(e)).slice(0, 6);
  result.errorCount = errors.length;
  await ctx.close();
  return result;
}

/* 判定：本站（真实页面）是否与安知鱼（线上）一致 */
function verdict(a, o) {
  if (!a.ok || !o.ok || !a.sky || !o.sky) return { verdict: '无法判定（有一边没量到）', checks: [] };
  const ratio = (x, y) => (y ? x / y : NaN);
  const rank = (q) => Object.entries(q).sort((p, q2) => q2[1] - p[1]).map(([k]) => k).join('>');
  const speedRatio = ratio(o.sky.speedPxPerFrame.p50, a.sky.speedPxPerFrame.p50);
  const meteorRatio = ratio(o.meteors.per3600Frames, a.meteors.per3600Frames);
  const checks = [
    { name: '画布层级：fixed 全屏、z-index 1（内容之上）、pointer-events none', anzhiyu: `${a.facts.position} / ${a.facts.zIndex} / ${a.facts.pointerEvents}`, ours: `${o.facts.position} / ${o.facts.zIndex} / ${o.facts.pointerEvents}`, pass: ['position', 'zIndex', 'pointerEvents'].every((k) => a.facts[k] === o.facts[k]) && a.facts.position === 'fixed' && a.facts.zIndex === '1' },
    { name: '朝右上的星占比', anzhiyu: a.sky.upRightShare, ours: o.sky.upRightShare, pass: o.sky.upRightShare >= TOL.upRightShareMin },
    { name: '仰角中位数（°）', anzhiyu: a.sky.angleDeg.p50, ours: o.sky.angleDeg.p50, pass: Math.abs(o.sky.angleDeg.p50 - a.sky.angleDeg.p50) <= TOL.medianAngleDeg },
    { name: '仰角 5% / 95% 分位（°）：每颗星角度各不相同', anzhiyu: `${a.sky.angleDeg.p5} / ${a.sky.angleDeg.p95}`, ours: `${o.sky.angleDeg.p5} / ${o.sky.angleDeg.p95}`, pass: ['p5', 'p95'].every((k) => Math.abs(o.sky.angleDeg[k] - a.sky.angleDeg[k]) <= TOL.angleTailDeg) },
    { name: '速度中位数（px / 帧）', anzhiyu: a.sky.speedPxPerFrame.p50, ours: o.sky.speedPxPerFrame.p50, pass: speedRatio >= TOL.speedRatio[0] && speedRatio <= TOL.speedRatio[1] },
    { name: '四象限疏密排序（越往右上越密）', anzhiyu: rank(a.sky.quadrantShare), ours: rank(o.sky.quadrantShare), pass: rank(a.sky.quadrantShare) === rank(o.sky.quadrantShare) },
    { name: '流星：每 3600 帧出现几颗', anzhiyu: a.meteors.per3600Frames, ours: o.meteors.per3600Frames, pass: meteorRatio >= TOL.meteorRateRatio[0] && meteorRatio <= TOL.meteorRateRatio[1] },
    { name: '流星：平均同屏颗数', anzhiyu: a.meteors.concurrentAvg, ours: o.meteors.concurrentAvg, pass: ratio(o.meteors.concurrentAvg, a.meteors.concurrentAvg) >= 0.4 && ratio(o.meteors.concurrentAvg, a.meteors.concurrentAvg) <= 2.5 },
  ];
  return { verdict: checks.every((c) => c.pass) ? '一致' : '不一致', checks, speedRatio: Number(speedRatio.toFixed(2)), meteorRateRatio: Number(meteorRatio.toFixed(2)) };
}

async function sheet(file, items) {
  const b2 = await chromium.launch({ headless: true, args: GPU_ARGS });
  try {
    const page = await b2.newPage({ viewport: { width: VIEWPORT.width, height: 600 } });
    await page.setContent(
      `<body style="margin:0;background:#000">${items
        .map(([f, label]) => {
          if (!fs.existsSync(f)) return '';
          const b64 = fs.readFileSync(f).toString('base64');
          return `<div style="position:relative"><img src="data:image/png;base64,${b64}" style="display:block;width:100%"><span style="position:absolute;left:8px;top:6px;background:rgba(0,0,0,.72);color:#fff;padding:2px 8px;font:14px sans-serif">${label}</span></div>`;
        })
        .join('')}</body>`,
    );
    await page.waitForTimeout(500);
    await page.screenshot({ path: file, fullPage: true });
  } finally {
    await b2.close();
  }
}

(async () => {
  const browser = await chromium.launch({ headless: true, args: GPU_ARGS });
  const report = { generatedAt: new Date().toISOString(), viewport: VIEWPORT, settleFrames: SETTLE_FRAMES, gpu: GPU_ARGS, tolerance: TOL };
  const current = fs.readFileSync(path.join(ROOT, 'src/lib/starry-universe.ts'), 'utf8');
  const ourEngineHtml = `<!doctype html><html lang="zh-CN" data-theme="dark" data-background="universe"><head><meta charset="utf-8"><style>
html,body{margin:0;height:100%}body{background:#0a0b12}
#universe{position:fixed;top:0;left:0;width:100%;height:100%;pointer-events:none;z-index:1;opacity:1}
</style></head><body><canvas id="universe"></canvas><script type="module">${transformSync(current, { loader: 'ts', target: 'es2022' }).code}\ninitStarryUniverse();</script></body></html>`;
  const anzhiyuEngineHtml = `<!doctype html><html lang="zh-CN" data-theme="dark"><head><meta charset="utf-8"><style>
html,body{margin:0;height:100%}body{background:#18171d}
canvas#universe{display:none}[data-theme="dark"] #universe{display:block;position:fixed;margin:0;padding:0;border:0;outline:0;left:0;top:0;width:100%;height:100%;pointer-events:none;z-index:1}
</style></head><body><canvas id="universe"></canvas><script>${fs.readFileSync(path.join(ROOT, 'scripts/dark_universe.js'), 'utf8')}</script></body></html>`;
  try {
    report.anzhiyu = await observe(browser, 'anzhiyu', {
      url: LIVE,
      darkByAttribute: true,
      note: '安知鱼博客线上站点，html[data-theme=dark]；星空脚本为 npm.elemecdn.com/anzhiyu-theme-static@1.0.0/dark/dark.js',
    });
    report.ours = await observe(browser, 'ours', {
      url: `${OURS}/`,
      note: '本站真实页面：深色 + 深空星海（手动选择）',
    });
    report.anzhiyuEngine = await observe(browser, 'anzhiyu-engine', {
      html: anzhiyuEngineHtml,
      note: '空白页 + 安知鱼 dark.js：只量安知鱼引擎本身',
    });
    report.oursEngine = await observe(browser, 'ours-engine', {
      html: ourEngineHtml,
      note: '空白页 + 本站星空引擎：只量本站引擎本身',
    });
  } catch (err) {
    report.fatal = String(err && err.stack ? err.stack : err);
  } finally {
    await browser.close();
  }
  report.verdict = verdict(report.anzhiyu, report.ours);
  try {
    await sheet(path.join(OUT, 'compare-screen.png'), [
      [path.join(OUT, 'anzhiyu-screen.png'), '安知鱼博客（线上 · 暗色）'],
      [path.join(OUT, 'ours-screen.png'), '本站（暗色 · 深空星海）'],
    ]);
    await sheet(path.join(OUT, 'compare-trails.png'), [
      [path.join(OUT, 'anzhiyu-trails.png'), '安知鱼博客 · 2.5 秒轨迹叠加'],
      [path.join(OUT, 'ours-trails.png'), '本站 · 2.5 秒轨迹叠加'],
    ]);
  } catch (err) {
    report.sheetError = String(err).slice(0, 200);
  }
  fs.writeFileSync(path.join(OUT, 'compare-report.json'), JSON.stringify(report, (_k, v) => (typeof v === 'string' && v.length > 300 ? `${v.slice(0, 300)}…` : v), 2));
  const brief = (r) => (r && r.ok ? JSON.stringify({ facts: r.facts, engineFps: r.engineFps, pageFps: r.pageFps, sky: r.sky, meteors: r.meteors, errors: r.errors }) : JSON.stringify(r));
  console.log(`[anzhiyu]        ${brief(report.anzhiyu)}`);
  console.log(`[ours]           ${brief(report.ours)}`);
  console.log(`[anzhiyu-engine] ${brief(report.anzhiyuEngine)}`);
  console.log(`[ours-engine]    ${brief(report.oursEngine)}`);
  console.log(`[verdict] ${report.verdict.verdict}`);
  for (const c of report.verdict.checks || []) console.log(`  ${c.pass ? 'PASS' : 'FAIL'}  ${c.name}  安知鱼=${c.anzhiyu}  本站=${c.ours}`);
  if (report.fatal) console.log('FATAL', report.fatal);
  console.log(`输出目录：${OUT}`);
  process.exitCode = report.fatal || report.verdict.verdict !== '一致' ? 1 : 0;
})();
