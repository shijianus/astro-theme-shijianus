#!/usr/bin/env node
/**
 * 深空星海 · 星空核验 (Starry Universe Sky Verification)
 *
 * 验收口径（与站长口径一致）：
 *   1. 完整星空：视口 6×4 分区每一格都必须有星（含右上角），不允许出现空档；
 *   2. 从左下到右上：新星诞生在左下角"星云育婴室"，所有星体朝右上漂移（三帧恒速轨迹追踪）；
 *   3. 对齐安知鱼：与 themes/anzhiyu 的 dark.js 原版（scripts/dark_universe.js）同屏同时长对照。
 *
 * 两段核验，各用合适的时间基准：
 *
 * A. 独立画布对照（隔离页面，只装星空引擎）—— Playwright 虚拟时钟逐帧推进，结果确定、可复现。
 *    在这里判定"稳态指标"（开局全体星同向漂移的瞬态过去之后，每格是否都有星、新生星出生地）。
 *      restored       = 当前 src/lib/starry-universe.ts
 *      legacy-<ref>   = --compare-ref 指定的历史版本（例如被替换掉的 69f3245）
 *      anzhiyu        = 安知鱼原版 dark.js（同时充当"无育婴室"的对照组）
 *
 * B. 站内实机核验（真实页面）—— 真实时间。页面脚本里有依赖真实时钟的循环，虚拟时钟会让重型页面
 *    变得极慢甚至卡死，所以这里按"实际渲染帧数"等待，方向追踪按实测帧率自适应间隔。
 *    首页 / 文章页 / 浅色+星海 / 留言板 / 切回雪境。
 *
 * 用法：
 *   node scripts/verify-starry-universe-sky.mjs --base http://127.0.0.1:4399 --out <dir> \
 *        [--settle 30] [--steady 120] [--compare-ref 69f3245] [--tag after]
 */
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { transformSync } from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const argv = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = argv.indexOf(name);
  return i >= 0 && argv[i + 1] != null ? argv[i + 1] : fallback;
};
const BASE = arg('--base', 'http://127.0.0.1:4321').replace(/\/$/, '');
const OUT = path.resolve(arg('--out', path.join(ROOT, 'scratch', 'starry-universe-sky')));
const SETTLE = Number(arg('--settle', '30')) * 1000;
const STEADY = Number(arg('--steady', '120')) * 1000;
const COMPARE_REF = arg('--compare-ref', '');
const TAG = arg('--tag', 'after');
const SKIP_SITE = argv.includes('--skip-site');
const SKIP_HARNESS = argv.includes('--skip-harness');
const VIEWPORT = { width: 1440, height: 900 };

// 星心亮度门槛（canvas alpha，0~255）
const FAINT = 6; // 任何可见的星（含刚生成、正在淡入的暗星）
const BRIGHT = 96; // 已经亮起来的星
const NEWBORN = [6, 40]; // 新生星：刚淡入不久，位置≈出生地
const MIN_STARS_PER_CELL_STEADY = 2; // "完整星空"（稳态 12 帧平均）：6×4 每格至少 2 颗
const MIN_STARS_PER_CELL_LIVE = 1; // "完整星空"（站内实拍）：6×4 每格都至少有 1 颗
const NURSERY = { xMax: 0.6, yMinFrac: 0.4 }; // 左下角育婴室判定框：x < 0.6w 且 y > 0.4h
// 新生星落在育婴室框内的比例：实测基线 ≈ 0.42，无育婴室的安知鱼原版 / 69f3245 ≈ 0.28~0.34。
// 判定线取 0.35（落在两簇之间）；同一轮里的安知鱼原版作为对照组一并报告。
const MIN_NEWBORN_SHARE = 0.35;
const SNAPSHOTS = 20; // 稳态采样帧数
const SNAP_GAP = 3000; // 稳态采样间隔（虚拟毫秒）
const TARGET_TRACK_FRAMES = 90; // 轨迹追踪每段间隔的目标帧数
const SITE_MIN_FRAMES = 300; // 站内实拍前至少让引擎渲染这么多帧（=5 秒 60fps，全部星都已淡入）
const SITE_FRAME_TIMEOUT = 240000;

const SITE_SKY_DARK =
  'radial-gradient(circle at 12% 88%, rgba(50, 70, 140, 0.45) 0%, transparent 55%), ' +
  'radial-gradient(circle at 50% -10%, rgba(30, 42, 82, 0.55) 0%, rgba(13, 15, 24, 0.96) 60%, #0a0b12 100%), #0a0b12';
const SITE_SKY_FLAT = '#0a0b12';
const ANZHIYU_SKY = '#18171d';

fs.mkdirSync(OUT, { recursive: true });

const report = {
  generatedAt: new Date().toISOString(),
  base: BASE,
  viewport: VIEWPORT,
  thresholds: {
    FAINT,
    BRIGHT,
    NEWBORN,
    MIN_STARS_PER_CELL_STEADY,
    MIN_STARS_PER_CELL_LIVE,
    NURSERY,
    MIN_NEWBORN_SHARE,
    SNAPSHOTS,
    SNAP_GAP,
    SITE_MIN_FRAMES,
  },
  settleSeconds: SETTLE / 1000,
  steadySeconds: STEADY / 1000,
  assertions: [],
  site: {},
  harness: {},
  consoleErrors: [],
};

function assert(id, desc, pass, detail) {
  report.assertions.push({ id, desc, pass: Boolean(pass), detail });
  console.log(`${pass ? 'PASS' : 'FAIL'}  [${id}] ${desc}${detail !== undefined ? '  -> ' + JSON.stringify(detail) : ''}`);
}

const savePng = (file, dataUrl) => fs.writeFileSync(file, Buffer.from(dataUrl.split(',')[1], 'base64'));
const median = (values) => values.slice().sort((p, q) => p - q)[Math.floor(values.length / 2)];

/* ------------------------------------------------------------------ */
/* 引擎帧计数：引擎每渲染一帧恰好调用一次 ctx.clearRect，只数它自己的帧    */
/* （页面上其它动画循环的 rAF 不算，否则真实页面上会高估帧数）            */
/* ------------------------------------------------------------------ */
async function engageEngineFrameCounter(page) {
  await page.evaluate(() => {
    if (window.__engineFrames !== undefined) return;
    window.__engineFrames = 0;
    const ctx = document.getElementById('universe').getContext('2d');
    const clearRect = ctx.clearRect.bind(ctx);
    ctx.clearRect = (...args) => {
      window.__engineFrames++;
      return clearRect(...args);
    };
  });
}
const engineFrames = (page) => page.evaluate(() => window.__engineFrames || 0);

/** 站内（真实时间）：等到引擎实际渲染满 n 帧，或超时 */
async function waitFrames(page, n, timeoutMs = SITE_FRAME_TIMEOUT) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    if ((await engineFrames(page)) >= n) break;
    await page.waitForTimeout(1000);
  }
  return engineFrames(page);
}

async function measureFps(page) {
  const c0 = await engineFrames(page);
  await page.waitForTimeout(2000);
  return Math.round(((await engineFrames(page)) - c0) / 2);
}

/* ------------------------------------------------------------------ */
/* 页面内测量：星心（连通域）+ 6×4 分区 + 四象限，双门槛                 */
/* ------------------------------------------------------------------ */
async function sample(page) {
  return page.evaluate(
    ({ FAINT, BRIGHT }) => {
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
      const cols = 6;
      const rows = 4;
      const zero = () => Array.from({ length: rows }, () => new Array(cols).fill(0));
      const cells = { all: zero(), bright: zero() };
      const quads = { all: { BL: 0, TL: 0, BR: 0, TR: 0 }, bright: { BL: 0, TL: 0, BR: 0, TR: 0 } };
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
        const cx = sx / cnt;
        const cy = sy / cnt;
        const bright = maxAlpha >= BRIGHT;
        const ci = Math.min(cols - 1, ((cx / w) * cols) | 0);
        const ri = Math.min(rows - 1, ((cy / h) * rows) | 0);
        const quad = cx < w / 2 ? (cy >= h / 2 ? 'BL' : 'TL') : cy >= h / 2 ? 'BR' : 'TR';
        cells.all[ri][ci]++;
        quads.all[quad]++;
        if (bright) {
          cells.bright[ri][ci]++;
          quads.bright[quad]++;
        }
        // [x, y, 像素数, 峰值 alpha]
        cores.push([cx, cy, cnt, maxAlpha]);
      }
      return { w, h, stars: { all: cores.length, bright: quads.bright.BL + quads.bright.TL + quads.bright.BR + quads.bright.TR }, cells, quads, cores };
    },
    { FAINT, BRIGHT },
  );
}

function summarize(s, minPerCell) {
  const all = s.cells.all.flat();
  const bright = s.cells.bright.flat();
  return {
    canvas: `${s.w}x${s.h}`,
    stars: s.stars,
    minCellStars: Math.min(...all),
    cellsBelowMin: all.filter((v) => v < minPerCell).length,
    minCellBright: Math.min(...bright),
    cellsAll: s.cells.all,
    quadsAll: s.quads.all,
  };
}

function newbornStats(list) {
  let n = 0;
  let inside = 0;
  for (const s of list) {
    for (const [x, y, size, alpha] of s.cores) {
      if (size > 16 || alpha < NEWBORN[0] || alpha > NEWBORN[1]) continue;
      if (x > s.w * 0.75) continue; // 右侧 25% 是淡出区，低 alpha 的星不是新生星
      n++;
      if (x < s.w * NURSERY.xMax && y > s.h * (1 - NURSERY.yMinFrac)) inside++;
    }
  }
  return { newborns: n, inNursery: inside, share: n ? Number((inside / n).toFixed(3)) : null };
}

function steadyStats(snaps) {
  const k = snaps.length;
  const avg = (f) => Math.round(snaps.reduce((a, s) => a + f(s), 0) / k);
  const cells = snaps[0].cells.all.map((row, r) => row.map((_, c) => Number((snaps.reduce((a, s) => a + s.cells.all[r][c], 0) / k).toFixed(1))));
  const quadsAll = {};
  for (const q of ['BL', 'TL', 'BR', 'TR']) quadsAll[q] = avg((s) => s.quads.all[q]);
  const flat = cells.flat();
  return {
    snapshots: k,
    stars: { all: avg((s) => s.stars.all), bright: avg((s) => s.stars.bright) },
    minCellStarsAvg: Math.min(...flat),
    cellsBelowMin: flat.filter((v) => v < MIN_STARS_PER_CELL_STEADY).length,
    cells,
    quadsAll,
    newborn: newbornStats(snaps),
  };
}

/* 三帧恒速轨迹追踪：A→B 与 B→C 位移必须一致（星体速度恒定），随机巧合几乎不可能同时满足 */
async function directionTest(page, advance, { dpr = 1, gapMs = 1500 } = {}) {
  const c0 = await engineFrames(page);
  const a = await sample(page);
  await advance(gapMs);
  const c1 = await engineFrames(page);
  const b = await sample(page);
  await advance(gapMs);
  const c2 = await engineFrames(page);
  const c = await sample(page);
  const f = ((c1 - c0) + (c2 - c1)) / 2;
  // 每帧位移（CSS px）：dx ∈ [0.15, 0.4]，dy ∈ [-0.3, -0.05]（安知鱼基线速度区间），留 15% 余量
  const x0 = 0.15 * f * 0.85 * dpr;
  const x1 = 0.4 * f * 1.15 * dpr;
  const y0 = 0.05 * f * 0.85 * dpr;
  const y1 = 0.3 * f * 1.15 * dpr;
  const boxes = {
    '左下→右上': [x0, x1, -y1, -y0],
    '右下→左上': [-x1, -x0, -y1, -y0],
    '左上→右下': [x0, x1, y0, y1],
    '右上→左下': [-x1, -x0, y0, y1],
  };
  const tol = Math.max(3, 0.05 * f) * dpr;
  const tracks = Object.fromEntries(Object.keys(boxes).map((k) => [k, 0]));
  const slopes = [];
  let tracked = 0;
  for (const [ax, ay, size, alpha] of a.cores) {
    if (size > 16 || alpha < 40) continue; // 彗星拖尾 / 过暗的星不参与
    tracked++;
    for (const [name, [lo, hi, vlo, vhi]] of Object.entries(boxes)) {
      for (const [bx, by] of b.cores) {
        if (!(bx - ax >= lo && bx - ax <= hi && by - ay >= vlo && by - ay <= vhi)) continue;
        const px = 2 * bx - ax;
        const py = 2 * by - ay;
        if (c.cores.some(([cx2, cy2]) => Math.abs(cx2 - px) <= tol && Math.abs(cy2 - py) <= tol)) {
          tracks[name]++;
          if (name === '左下→右上') slopes.push(-((by - ay) / dpr) / ((bx - ax) / dpr));
          break;
        }
      }
    }
  }
  const ur = tracks['左下→右上'];
  const others = Object.entries(tracks).filter(([k]) => k !== '左下→右上').map(([, v]) => v);
  return {
    framesPerGap: Number(f.toFixed(1)),
    gapMs,
    tracked,
    tracks,
    upRightRate: tracked ? Number((ur / tracked).toFixed(3)) : 0,
    upRightOverBestOther: Math.max(...others) ? Number((ur / Math.max(...others)).toFixed(2)) : null,
    medianSlopeDyOverDx: slopes.length ? Number(median(slopes).toFixed(2)) : null,
  };
}

/* 轨迹合成：把若干帧叠加成一张图，直接显示星流走向 */
async function trailComposite(page, advance, file, { steps = 30, stepMs = 100, bg = SITE_SKY_FLAT } = {}) {
  await page.evaluate((background) => {
    const c = document.getElementById('universe');
    const o = document.createElement('canvas');
    o.width = c.width;
    o.height = c.height;
    const x = o.getContext('2d');
    x.globalCompositeOperation = 'lighter';
    const f = document.createElement('canvas');
    f.width = c.width;
    f.height = c.height;
    window.__trail = { c, o, x, f, bg: background };
  }, bg);
  for (let i = 0; i < steps; i++) {
    await page.evaluate(() => window.__trail.x.drawImage(window.__trail.c, 0, 0));
    await advance(stepMs);
  }
  const dataUrl = await page.evaluate(() => {
    const t = window.__trail;
    const fx = t.f.getContext('2d');
    fx.fillStyle = t.bg;
    fx.fillRect(0, 0, t.f.width, t.f.height);
    fx.drawImage(t.o, 0, 0);
    const url = t.f.toDataURL('image/png');
    delete window.__trail;
    return url;
  });
  savePng(file, dataUrl);
}

async function canvasSnapshot(page, file, bg = SITE_SKY_FLAT) {
  const dataUrl = await page.evaluate((background) => {
    const c = document.getElementById('universe');
    const f = document.createElement('canvas');
    f.width = c.width;
    f.height = c.height;
    const fx = f.getContext('2d');
    fx.fillStyle = background;
    fx.fillRect(0, 0, f.width, f.height);
    fx.drawImage(c, 0, 0);
    return f.toDataURL('image/png');
  }, bg);
  savePng(file, dataUrl);
}

/* 三帧差分：A（正常）/ B（仅隐藏星空画布）/ A′（恢复）。A→B 消失且 A′→A 复现的像素 = 真正透出来的星点。
   UI、动画、卡片内容在 A 与 A′ 之间自身也在变，会被"A 与 A′ 必须一致"这一条天然排除。 */
async function visibleStarPixels(browser, shots) {
  const p = await browser.newPage({ viewport: { width: 16, height: 16 } });
  try {
    return await p.evaluate(
      async ([a, b, a2]) => {
        const load = async (b64) => {
          const img = new Image();
          img.src = `data:image/png;base64,${b64}`;
          await img.decode();
          const c = document.createElement('canvas');
          c.width = img.naturalWidth;
          c.height = img.naturalHeight;
          c.getContext('2d').drawImage(img, 0, 0);
          return c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
        };
        const [da, db, da2] = await Promise.all([load(a), load(b), load(a2)]);
        const T = 36; // |ΔR|+|ΔG|+|ΔB| 之和的门槛：一颗 alpha≥0.16 的星叠在深夜色上一定超过它
        let vanished = 0;
        let restored = 0;
        let unstable = 0;
        for (let i = 0; i < da.length; i += 4) {
          const dAB = Math.abs(da[i] - db[i]) + Math.abs(da[i + 1] - db[i + 1]) + Math.abs(da[i + 2] - db[i + 2]);
          if (dAB <= T) continue;
          vanished++;
          const dAA = Math.abs(da[i] - da2[i]) + Math.abs(da[i + 1] - da2[i + 1]) + Math.abs(da[i + 2] - da2[i + 2]);
          if (dAA <= T / 2) restored++;
          else unstable++;
        }
        return { vanished, restored, unstable };
      },
      shots,
    );
  } finally {
    await p.close();
  }
}

async function onScreenProbe(page, browser, stem) {
  const shotA = await page.screenshot();
  await page.evaluate(() => {
    document.getElementById('universe').style.visibility = 'hidden';
  });
  await page.waitForTimeout(350);
  const shotB = await page.screenshot();
  await page.evaluate(() => {
    document.getElementById('universe').style.visibility = '';
  });
  await page.waitForTimeout(350);
  const shotA2 = await page.screenshot();
  fs.writeFileSync(path.join(OUT, `${TAG}-${stem}-screen.png`), shotA);
  const diff = await visibleStarPixels(browser, [shotA, shotB, shotA2].map((b) => b.toString('base64')));
  const canvasLit = await page.evaluate(() => {
    const c = document.getElementById('universe');
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 3; i < d.length; i += 4) if (d[i] >= 40) n++;
    return n;
  });
  return { ...diff, canvasLit, visibleShare: canvasLit ? Number((diff.restored / canvasLit).toFixed(2)) : null };
}

/* ------------------------------------------------------------------ */
/* A. 独立画布对照（虚拟时钟）                                           */
/* ------------------------------------------------------------------ */
function harnessHtml({ sky, canvasCss }) {
  return `<!doctype html>
<html lang="zh-CN" data-theme="dark" data-background="universe">
<head><meta charset="utf-8"><style>
html,body{margin:0;height:100%}
body{background:${sky}}
${canvasCss}
</style></head>
<body><canvas id="universe"></canvas></html>`;
}

const SITE_CANVAS_CSS = `#universe{position:fixed;top:0;left:0;width:100%;height:100%;pointer-events:none;z-index:-1;opacity:0;transition:opacity .4s ease}
html[data-background='universe'] #universe{opacity:1}`;
const HEAD_CANVAS_CSS = `canvas#universe{display:none}
[data-theme='dark'] #universe{display:block;position:fixed;margin:0;padding:0;border:0;outline:0;top:0;left:0;width:100%;height:100%;pointer-events:none;z-index:1}`;
const ANZHIYU_CANVAS_CSS = `canvas#universe{display:none}
[data-theme="dark"] #universe{display:block;position:fixed;margin:0;padding:0;border:0;outline:0;left:0;top:0;width:100%;height:100%;pointer-events:none;z-index:1}`;

const compileTs = (ts) => transformSync(ts, { loader: 'ts', target: 'es2022' }).code;

async function runHarness(browser, name, { sky, canvasCss, install, dpr = 1, shots = true }) {
  const ctx = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: dpr, reducedMotion: 'no-preference' });
  const page = await ctx.newPage();
  await page.setContent(harnessHtml({ sky, canvasCss }));
  await page.clock.install();
  await engageEngineFrameCounter(page);
  await install(page);
  await page.waitForFunction(() => {
    const cs = getComputedStyle(document.getElementById('universe'));
    return cs.display !== 'none' && Number(cs.opacity) > 0.95;
  }, null, { timeout: 15000 });
  const advance = (ms) => page.clock.runFor(ms);

  await advance(SETTLE);
  const atSettle = summarize(await sample(page), MIN_STARS_PER_CELL_LIVE);
  if (shots) {
    await page.screenshot({ path: path.join(OUT, `${TAG}-${name}-30s.png`) });
    await canvasSnapshot(page, path.join(OUT, `${TAG}-${name}-30s-canvas.png`), sky.startsWith('#') ? sky : SITE_SKY_FLAT);
  }
  const direction = await directionTest(page, (ms) => page.clock.runFor(ms), { dpr, gapMs: 1500 });
  if (shots) await trailComposite(page, advance, path.join(OUT, `${TAG}-${name}-trails.png`), { bg: sky.startsWith('#') ? sky : SITE_SKY_FLAT });

  await advance(Math.max(0, STEADY - SETTLE));
  const snaps = [];
  for (let i = 0; i < SNAPSHOTS; i++) {
    if (i) await advance(SNAP_GAP);
    snaps.push(await sample(page));
  }
  const steady = steadyStats(snaps);
  if (shots) {
    await page.screenshot({ path: path.join(OUT, `${TAG}-${name}-steady.png`) });
    await canvasSnapshot(page, path.join(OUT, `${TAG}-${name}-steady-canvas.png`), sky.startsWith('#') ? sky : SITE_SKY_FLAT);
  }
  await ctx.close();

  const result = { dpr, atSettle, steady, direction };
  report.harness[name] = result;
  console.log(`\n[harness:${name}] ${JSON.stringify(result)}`);
  return result;
}

async function runHarnessSuite(browser) {
  console.log('\n===== A. 独立画布对照（同一视口 / 同一时间轴 / 虚拟时钟逐帧推进） =====');
  const current = fs.readFileSync(path.join(ROOT, 'src/lib/starry-universe.ts'), 'utf8');

  const restored = await runHarness(browser, 'restored', {
    sky: SITE_SKY_DARK,
    canvasCss: SITE_CANVAS_CSS,
    install: async (page) => {
      await page.addScriptTag({ type: 'module', content: `${compileTs(current)}\ninitStarryUniverse();` });
    },
  });
  assert('harness.complete', '还原版：完整星空，稳态下 6×4 分区每格都有星（含右上角）', restored.steady.cellsBelowMin === 0, {
    minCellStarsAvg: restored.steady.minCellStarsAvg,
    stars: restored.steady.stars,
    cells: restored.steady.cells,
  });
  assert('harness.direction', '还原版：星流方向左下→右上（三帧恒速轨迹）', restored.direction.upRightRate >= 0.5 && restored.direction.upRightOverBestOther >= 5, restored.direction);

  if (COMPARE_REF) {
    await runHarness(browser, `legacy-${COMPARE_REF}`, {
      sky: 'radial-gradient(circle at 50% -10%, rgba(30, 42, 82, 0.55) 0%, rgba(13, 15, 24, 0.96) 60%, #0a0b12 100%), #0a0b12',
      canvasCss: HEAD_CANVAS_CSS,
      install: async (page) => {
        const legacy = execFileSync('git', ['show', `${COMPARE_REF}:src/lib/starry-universe.ts`], { cwd: ROOT, encoding: 'utf8' });
        await page.addScriptTag({ type: 'module', content: `${compileTs(legacy)}\ninitStarryUniverse();` });
      },
    });
  }

  const anzhiyu = await runHarness(browser, 'anzhiyu', {
    sky: ANZHIYU_SKY,
    canvasCss: ANZHIYU_CANVAS_CSS,
    install: async (page) => {
      await page.addScriptTag({ content: fs.readFileSync(path.join(ROOT, 'scripts/dark_universe.js'), 'utf8') });
    },
  });

  assert(
    'harness.origin',
    '还原版：新星诞生在左下角星云育婴室（新生星落在育婴室框内的比例；括号内为安知鱼原版对照组）',
    restored.steady.newborn.share >= MIN_NEWBORN_SHARE,
    { restored: restored.steady.newborn, control: anzhiyu.steady.newborn, line: MIN_NEWBORN_SHARE },
  );
  assert(
    'anzhiyu.parity',
    '对齐安知鱼：还原版与原版的漂移方向、速度一致（同为左下→右上）',
    anzhiyu.direction.upRightRate >= 0.5 && restored.direction.upRightRate >= 0.5 && Math.abs(restored.direction.medianSlopeDyOverDx - anzhiyu.direction.medianSlopeDyOverDx) < 0.15,
    {
      anzhiyu: anzhiyu.direction,
      restored: restored.direction,
      stars: { anzhiyu: anzhiyu.steady.stars, restored: restored.steady.stars },
      sparsestCell: { anzhiyu: anzhiyu.steady.minCellStarsAvg, restored: restored.steady.minCellStarsAvg },
    },
  );

  // HiDPI（DPR=2）下画布铺满视口且依旧完整
  const hidpi = await runHarness(browser, 'restored-hidpi', {
    sky: SITE_SKY_FLAT,
    canvasCss: SITE_CANVAS_CSS,
    dpr: 2,
    shots: false,
    install: async (page) => {
      await page.addScriptTag({ type: 'module', content: `${compileTs(current)}\ninitStarryUniverse();` });
    },
  });
  assert('hidpi.complete', '还原版 @2x：画布铺满视口，稳态下 6×4 分区每格都有星', hidpi.atSettle.canvas === `${VIEWPORT.width * 2}x${VIEWPORT.height * 2}` && hidpi.steady.cellsBelowMin === 0, {
    canvas: hidpi.atSettle.canvas,
    minCellStarsAvg: hidpi.steady.minCellStarsAvg,
  });
  assert('hidpi.direction', '还原版 @2x：星流方向同为左下→右上', hidpi.direction.upRightRate >= 0.5 && hidpi.direction.upRightOverBestOther >= 5, hidpi.direction);

  // 拼一张三方对照图（稳态画面）
  const names = ['restored', ...(COMPARE_REF ? [`legacy-${COMPARE_REF}`] : []), 'anzhiyu'];
  const labels = {
    restored: '还原版（基线 5658542 / Task 221）',
    [`legacy-${COMPARE_REF}`]: `被替换的版本（${COMPARE_REF}）`,
    anzhiyu: '安知鱼原版 dark.js',
  };
  const sheet = await browser.newPage({ viewport: { width: VIEWPORT.width, height: 600 } });
  await sheet.setContent(`<body style="margin:0;background:#000;color:#fff;font:16px sans-serif">${names
    .map((n) => {
      const b64 = fs.readFileSync(path.join(OUT, `${TAG}-${n}-steady.png`)).toString('base64');
      return `<div style="position:relative"><img src="data:image/png;base64,${b64}" style="display:block;width:100%"><span style="position:absolute;left:8px;top:6px;background:rgba(0,0,0,.65);padding:2px 8px">${labels[n]} · 稳态</span></div>`;
    })
    .join('')}</body>`);
  await sheet.waitForTimeout(500);
  await sheet.screenshot({ path: path.join(OUT, `${TAG}-compare-sheet.png`), fullPage: true });
  await sheet.close();
}

/* ------------------------------------------------------------------ */
/* B. 站内实机核验（真实时间）                                           */
/* ------------------------------------------------------------------ */
async function gotoReady(page, url) {
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 240000 });
  await page
    .waitForFunction(() => document.documentElement.classList.contains('theme-ready'), null, { timeout: 90000 })
    .catch(() => {});
}

async function canvasFacts(page) {
  return page.evaluate(() => {
    const c = document.getElementById('universe');
    if (!c) return null;
    const cs = getComputedStyle(c);
    const bg = getComputedStyle(document.getElementById('web_bg'));
    return {
      theme: document.documentElement.dataset.theme,
      background: document.documentElement.dataset.background,
      source: document.documentElement.dataset.backgroundSource,
      display: cs.display,
      opacity: cs.opacity,
      zIndex: cs.zIndex,
      inline: (c.getAttribute('style') || '').replace(/^position: fixed; /, ''),
      canvasPx: `${c.width}x${c.height}`,
      viewport: `${innerWidth}x${innerHeight}@${devicePixelRatio}`,
      nebula: /circle at 12% 88%/.test(bg.backgroundImage),
    };
  });
}

const skyVisible = (f) => f && f.display !== 'none' && Number(f.opacity) >= 0.95 && f.zIndex === '-1';

/* 通过导航栏"切换主题"进入深色 + 深空星海：等 React 岛水合完成再点，并校验确实切换成功 */
async function toggleThemeViaNav(page) {
  const sel = 'a[aria-label="切换主题"]';
  await page.waitForFunction((s) => {
    const el = document.querySelector(s);
    return !!el && Object.keys(el).some((k) => k.startsWith('__reactProps'));
  }, sel, { timeout: 90000 });
  const before = await page.evaluate(() => document.documentElement.dataset.theme);
  const loc = page.locator(sel).first();
  let how = '真实点击';
  try {
    await loc.click({ timeout: 8000 });
  } catch {
    await loc.evaluate((el) => el.click());
    how = 'el.click()（真实点击被判定不可点时的兜底）';
  }
  try {
    await page.waitForFunction((b) => document.documentElement.dataset.theme !== b, before, { timeout: 8000 });
  } catch {
    await loc.evaluate((el) => el.click());
    how += ' + 水合后重试';
    await page.waitForFunction((b) => document.documentElement.dataset.theme !== b, before, { timeout: 15000 });
  }
  return how;
}

const universeActive = () => {
  const c = document.getElementById('universe');
  return document.documentElement.dataset.background === 'universe' && !!c && Number(getComputedStyle(c).opacity) > 0.95;
};

async function skyChecks(browser, page, key, fileStem) {
  await engageEngineFrameCounter(page);
  const frames = await waitFrames(page, SITE_MIN_FRAMES);
  const fps = await measureFps(page);
  const facts = await canvasFacts(page);
  const live = summarize(await sample(page), MIN_STARS_PER_CELL_LIVE);
  await page.screenshot({ path: path.join(OUT, `${TAG}-${fileStem}.png`) });
  await canvasSnapshot(page, path.join(OUT, `${TAG}-${fileStem}-canvas.png`));

  const newbornSnaps = [];
  for (let i = 0; i < 4; i++) {
    if (i) await page.waitForTimeout(2500);
    newbornSnaps.push(await sample(page));
  }
  const newborn = newbornStats(newbornSnaps);

  // 低帧率时拉长间隔，保证每段轨迹有足够位移
  const gapMs = Math.min(20000, Math.max(1500, Math.round((TARGET_TRACK_FRAMES / Math.max(fps, 1)) * 1000)));
  const direction = await directionTest(page, (ms) => page.waitForTimeout(ms), { gapMs });
  const stepMs = Math.min(500, Math.max(100, Math.round(1500 / Math.max(fps, 1))));
  await trailComposite(page, (ms) => page.waitForTimeout(ms), path.join(OUT, `${TAG}-${fileStem}-trails.png`), { steps: 40, stepMs });
  const onScreen = await onScreenProbe(page, browser, fileStem);

  const result = { frames, fps, facts, live, newborn, direction, onScreen };
  report.site[key] = result;
  console.log(`\n[site:${key}] ${JSON.stringify(result)}`);
  assert(`${key}.visible`, `${key}：#universe 画布可见（opacity≈1，z-index=-1 位于内容之下，带左下星云辉光）`, skyVisible(facts) && facts.nebula && facts.canvasPx === `${VIEWPORT.width}x${VIEWPORT.height}`, facts);
  assert(`${key}.complete`, `${key}：完整星空，真实页面上 6×4 分区每格都有星`, live.cellsBelowMin === 0, { minCellStars: live.minCellStars, stars: live.stars, cells: live.cellsAll });
  assert(`${key}.direction`, `${key}：星流方向左下→右上（三帧恒速轨迹）`, direction.upRightRate >= 0.5 && direction.upRightOverBestOther >= 5, direction);
  assert(`${key}.onScreen`, `${key}：真实页面截图里看得到星点（隐藏画布后消失、恢复后复现的像素）`, onScreen.restored >= 40 && onScreen.visibleShare !== null && onScreen.visibleShare >= 0.2, onScreen);
  return result;
}

async function runSite(browser) {
  console.log('\n===== B. 站内实机核验（真实时间） =====');
  const ctx = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: 1, locale: 'zh-CN', reducedMotion: 'no-preference' });
  const watch = (page, label) => {
    page.on('console', (m) => {
      if (m.type() === 'error') report.consoleErrors.push({ where: label, url: page.url(), text: m.text().slice(0, 240) });
    });
    page.on('pageerror', (e) => report.consoleErrors.push({ where: label, url: page.url(), pageerror: String(e).slice(0, 240) }));
  };
  const setPrefs = (page, prefs) =>
    page.evaluate((p) => {
      for (const [k, v] of Object.entries(p)) {
        if (v == null) localStorage.removeItem(k);
        else localStorage.setItem(k, v);
      }
    }, prefs);

  // 1) 首页：默认浅色雪境 → 点击导航"切换主题" → 深色 + 深空星海（真实用户路径）
  {
    const page = await ctx.newPage();
    watch(page, 'home');
    await gotoReady(page, `${BASE}/`);
    const initial = await canvasFacts(page);
    assert('default.hidden', '首页默认态：浅色 + 冬日雪境，星空画布隐藏', initial && initial.theme === 'light' && initial.background === 'snow' && Number(initial.opacity) < 0.05, initial);
    await engageEngineFrameCounter(page);
    report.site.toggleHow = await toggleThemeViaNav(page);
    await page.waitForFunction(universeActive, null, { timeout: 30000 });
    await skyChecks(browser, page, 'homeDark', 'home-dark-universe-top');
    // 滚到页脚附近：大面积露出天空，肉眼核对"左下角星云 + 向右上延伸的完整星海"
    await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }));
    await page.waitForTimeout(2500);
    await page.screenshot({ path: path.join(OUT, `${TAG}-home-dark-universe-footer.png`) });
    await page.close();
  }

  // 2) 文章页（偏好已持久化为 深色 + 星海）
  {
    const page = await ctx.newPage();
    watch(page, 'post');
    await gotoReady(page, `${BASE}/posts/hello-world/`);
    await page.waitForFunction(universeActive, null, { timeout: 30000 });
    await skyChecks(browser, page, 'postDark', 'post-dark-universe');
    await setPrefs(page, { 'shijianus-theme': 'light', 'shijianus-background': 'universe', 'shijianus-background-source': 'manual' });
    await page.close();
  }

  // 3) 浅色主题 + 手动选择深空星海
  {
    const page = await ctx.newPage();
    watch(page, 'homeLight');
    await gotoReady(page, `${BASE}/`);
    await page.waitForFunction(
      () => document.documentElement.dataset.theme === 'light' && document.documentElement.dataset.background === 'universe' && Number(getComputedStyle(document.getElementById('universe')).opacity) > 0.95,
      null,
      { timeout: 30000 },
    );
    await page.waitForTimeout(1200);
    await skyChecks(browser, page, 'homeLight', 'home-light-universe');
    await setPrefs(page, { 'shijianus-theme': 'dark', 'shijianus-background': null, 'shijianus-background-source': 'auto' });
    await page.close();
  }

  // 4) 留言板：基线设计为独立的 DOM 星层（不启动画布引擎）
  {
    const page = await ctx.newPage();
    watch(page, 'guestbook');
    await gotoReady(page, `${BASE}/guestbook/`);
    await page.waitForTimeout(6000);
    const gb = await page.evaluate(() => {
      const layer = document.querySelector('.gb-ambient');
      const c = document.getElementById('universe');
      return {
        theme: document.documentElement.dataset.theme,
        background: document.documentElement.dataset.background,
        ambient: layer
          ? {
              dots: layer.children.length,
              shadowStars: ((getComputedStyle(layer).getPropertyValue('--gb-stars') || '').match(/rgb\(/g) || []).length,
            }
          : null,
        canvasOpacity: c ? getComputedStyle(c).opacity : null,
      };
    });
    await page.screenshot({ path: path.join(OUT, `${TAG}-guestbook-dark-universe.png`) });
    report.site.guestbook = gb;
    console.log(`\n[site:guestbook] ${JSON.stringify(gb)}`);
    assert('guestbook.ambient', '留言板：深色+星海下独立星层已生成（box-shadow 星点 + 漂移星），画布引擎保持挂起', gb.background === 'universe' && gb.ambient && gb.ambient.dots > 0 && gb.ambient.shadowStars > 100 && Number(gb.canvasOpacity) < 0.05, gb);
    await setPrefs(page, { 'shijianus-theme': null, 'shijianus-background': null, 'shijianus-background-source': null });
    await page.close();
  }

  // 5) 清除偏好后回到默认：画布隐藏
  {
    const page = await ctx.newPage();
    watch(page, 'default');
    await gotoReady(page, `${BASE}/`);
    await page.waitForTimeout(1500);
    const back = await canvasFacts(page);
    report.site.backToDefault = back;
    assert('default.restored', '清除偏好后回到浅色雪境，星空画布隐藏', back && back.theme === 'light' && back.background === 'snow' && Number(back.opacity) < 0.05, back);
    await page.close();
  }
  await ctx.close();
}

(async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    if (!SKIP_HARNESS) await runHarnessSuite(browser);
    if (!SKIP_SITE) await runSite(browser);
  } catch (err) {
    report.fatal = String(err && err.stack ? err.stack : err);
    console.error('\nFATAL:', report.fatal);
  } finally {
    await browser.close();
  }
  const failed = report.assertions.filter((a) => !a.pass);
  report.summary = { total: report.assertions.length, passed: report.assertions.length - failed.length, failed: failed.length };
  fs.writeFileSync(path.join(OUT, `${TAG}-report.json`), JSON.stringify(report, (_k, v) => (typeof v === 'string' && v.length > 400 ? `${v.slice(0, 400)}…` : v), 2));
  console.log(`\n===== 结果：${report.summary.passed}/${report.summary.total} 通过，失败 ${report.summary.failed}${report.fatal ? '（含 FATAL）' : ''} =====`);
  console.log(`报告与截图：${OUT}`);
  process.exitCode = failed.length || report.fatal ? 1 : 0;
})();
