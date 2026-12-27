#!/usr/bin/env node
/**
 * 深空星海 · 星空核验 (Starry Universe Sky Verification)
 *
 * 验收口径（与站长口径一致）：
 *   1. 完整星空：视口 6×4 分区每一格都必须有星（含右上角），不允许出现空档；
 *   2. 从左下到右上：所有星都朝右上、没有乱飞（三帧恒速轨迹），鼠标来回划过也不散开；
 *   3. 与安知鱼一致：与安知鱼原版 dark.js（线上博客加载的同一份脚本，见 scripts/dark_universe.js）
 *      同视口、同时间轴对照 —— 每颗星仰角各不相同、星点越往右上越密、流星频率同一量级；
 *   4. 层级与安知鱼一致：画布在内容之上（z-index: 1），真实页面截图里看得到星点和流星。
 *
 * 两段核验，各用合适的时间基准：
 *
 * A. 独立画布对照（隔离页面，只装星空引擎）—— Playwright 虚拟时钟逐帧推进，结果确定、可复现。
 *    在这里判定"稳态指标"（每格是否都有星、整片星空是否同向、流星是否偶尔出现）。
 *      restored       = 当前 src/lib/starry-universe.ts
 *      legacy-<ref>   = --compare-ref 指定的历史版本（例如被替换掉的 69f3245）
 *      anzhiyu        = 安知鱼原版 dark.js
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
import { starfieldEnabled } from '../src/config/starfield.ts';
import { measureBackground } from './measure-background.mjs';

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
const MIN_STARS_PER_CELL_STEADY = 1; // "完整星空"（稳态 20 帧平均）：6×4 每格都至少有 1 颗（安知鱼原版实测最稀疏格 2~3 颗）
const MIN_STARS_PER_CELL_LIVE = 1; // "完整星空"（站内实拍）：6×4 每格都至少有 1 颗
// "与安知鱼一致"的判定口径：同一视口、同一时间轴（虚拟时钟 60fps）下，当前版 vs 安知鱼原版 dark.js
const SAME_AS_ANZHIYU = {
  minUpRightRate: 0.9, // 朝右上的星占比（安知鱼原版实测 0.95）
  minUpRightOverOther: 5, // 朝右上的轨迹数 / 其它方向最多者
  medianSlopeDelta: 0.08, // 仰角中位数（dy/dx）允许偏差
  slopeMinBelow: 0.35, // 仰角范围：两边都应"每颗星角度不同"
  slopeMaxAbove: 1.2,
  starRatio: [0.7, 1.4], // 可见星数之比
  meteorRateRatio: [0.5, 2.0], // 流星出现频率之比（按每 3600 帧折算）
};
const SNAPSHOTS = 20; // 稳态采样帧数
const SNAP_GAP = 3000; // 稳态采样间隔（虚拟毫秒）
const TARGET_TRACK_FRAMES = 60; // 轨迹追踪每段间隔的目标帧数
const SITE_MIN_FRAMES = 300; // 站内实拍前至少让引擎渲染这么多帧（=5 秒 60fps，星群进入稳态）
const SITE_FRAME_TIMEOUT = 240000;

const SITE_SKY_DARK = 'radial-gradient(circle at 50% -10%, rgba(30, 42, 82, 0.55) 0%, rgba(13, 15, 24, 0.96) 60%, #0a0b12 100%), #0a0b12';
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
    MIN_STARS_PER_CELL_STEADY,
    MIN_STARS_PER_CELL_LIVE,
    SAME_AS_ANZHIYU,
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

/* 流星记录：引擎每帧给每个流星光核画一次 r=1.5 的圆（巨星是 r=2）。
   引擎每帧开头调用一次 clearRect —— 借它把"上一帧画了几个光核"记成一帧。须在帧计数器之后调用。 */
async function engageMeteorLog(page) {
  await page.evaluate(() => {
    if (window.__meteorLog) return;
    const log = (window.__meteorLog = { frames: [], arcs: [], heads: 0 });
    const proto = CanvasRenderingContext2D.prototype;
    const arc = proto.arc;
    proto.arc = function (x, y, r, ...rest) {
      if (r === 1.5 && this.canvas && this.canvas.id === 'universe') {
        log.heads++;
        log.arcs.push([log.frames.length, x, y]);
      }
      return arc.call(this, x, y, r, ...rest);
    };
    const ctx = document.getElementById('universe').getContext('2d');
    const clearRect = ctx.clearRect;
    ctx.clearRect = (...args) => {
      log.frames.push([Math.round(performance.now()), log.heads]);
      log.heads = 0;
      return clearRect(...args);
    };
  });
}

/* 从"每帧光核数"序列里统计流星：出现次数（同屏数上升量）、同屏均值、单颗时长、逐帧位移方向 */
function summarizeMeteors(frames, arcs, sinceMs, untilMs) {
  const first = frames.findIndex(([t]) => t >= sinceMs);
  const from = first < 0 ? frames.length : first;
  const end = frames.findIndex(([t]) => t > untilMs);
  const to = end < 0 ? frames.length : end;
  const series = frames.slice(from, to);
  const out = { frames: series.length, spawns: 0, per3600Frames: 0, concurrentAvg: 0, concurrentMax: 0, upRightShare: null, medianAngleDeg: null };
  if (series.length < 2) return out;
  const firstArcOfFrame = new Map();
  for (const a of arcs) if (a[0] >= from && a[0] < to && !firstArcOfFrame.has(a[0])) firstArcOfFrame.set(a[0], a);
  let spawns = 0;
  let concurrent = 0;
  const steps = [];
  for (let i = 1; i < series.length; i++) {
    const k = series[i][1];
    spawns += Math.max(0, k - series[i - 1][1]);
    concurrent += k;
    // 连续两帧都只有一颗流星时，两帧光核位置之差 = 这颗流星的逐帧位移
    if (k === 1 && series[i - 1][1] === 1) {
      const a = firstArcOfFrame.get(from + i - 1);
      const b = firstArcOfFrame.get(from + i);
      if (a && b) steps.push([b[1] - a[1], b[2] - a[2]]);
    }
  }
  const up = steps.filter(([dx, dy]) => dx > 0 && dy < 0);
  return {
    ...out,
    spawns,
    per3600Frames: Number(((spawns / (series.length - 1)) * 3600).toFixed(1)), // 每 3600 帧（= 60fps 下一分钟）出现几颗
    concurrentAvg: Number((concurrent / series.length).toFixed(2)),
    concurrentMax: Math.max(...series.map(([, k]) => k)),
    durationFramesAvg: spawns ? Math.round(concurrent / spawns) : null,
    upRightShare: steps.length ? Number((up.length / steps.length).toFixed(3)) : null,
    medianAngleDeg: up.length ? Number(median(up.map(([dx, dy]) => (Math.atan2(-dy, dx) * 180) / Math.PI)).toFixed(1)) : null,
  };
}

async function meteorStats(page, { sinceMs = 0 } = {}) {
  const { frames, arcs, now } = await page.evaluate(() => ({ frames: window.__meteorLog.frames, arcs: window.__meteorLog.arcs, now: Math.round(performance.now()) }));
  return summarizeMeteors(frames, arcs, sinceMs, now);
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
  // 安知鱼原版每帧位移（CSS px）：dx ∈ [0.15, 0.4]，dy ∈ [-0.3, -0.05]，留 15% 余量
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
  const spread = [];
  let tracked = 0;
  for (const [ax, ay, size, alpha] of a.cores) {
    if (size > 16 || alpha < 40) continue; // 流星拖尾 / 过暗的星不参与
    tracked++;
    for (const [name, [lo, hi, vlo, vhi]] of Object.entries(boxes)) {
      for (const [bx, by] of b.cores) {
        if (!(bx - ax >= lo && bx - ax <= hi && by - ay >= vlo && by - ay <= vhi)) continue;
        const px = 2 * bx - ax;
        const py = 2 * by - ay;
        if (c.cores.some(([cx2, cy2]) => Math.abs(cx2 - px) <= tol && Math.abs(cy2 - py) <= tol)) {
          tracks[name]++;
          if (name === '左下→右上') {
            const slope = -((by - ay) / dpr) / ((bx - ax) / dpr);
            slopes.push(slope);
            // 位移够大的轨迹才算仰角（质心有像素级取整噪声）
            if ((bx - ax) / dpr >= 12) spread.push(Number(slope.toFixed(2)));
          }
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
    slopeSpread: spread.length ? { n: spread.length, min: Math.min(...spread), max: Math.max(...spread) } : null,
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

/* 让引擎"停笔"：绘制调用全部变成空操作，画布内容定格（循环仍在跑，恢复后自然继续）。
   A 与 A′ 之间星点不再移动，三帧差分才稳定 */
const freezeEngine = (page, on) =>
  page.evaluate((on) => {
    const ctx = document.getElementById('universe').getContext('2d');
    window.__ctxMethods ||= { clearRect: ctx.clearRect, fillRect: ctx.fillRect, arc: ctx.arc, fill: ctx.fill, beginPath: ctx.beginPath, closePath: ctx.closePath };
    if (on) for (const k of Object.keys(window.__ctxMethods)) ctx[k] = () => {};
    else for (const [k, v] of Object.entries(window.__ctxMethods)) ctx[k] = v;
  }, on);

async function onScreenProbe(page, browser, stem) {
  await freezeEngine(page, true);
  try {
    await page.waitForTimeout(1200);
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
  } finally {
    await freezeEngine(page, false);
  }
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

const SITE_CANVAS_CSS = `#universe{position:fixed;top:0;left:0;width:100%;height:100%;pointer-events:none;z-index:1;opacity:0;transition:opacity .4s ease}
html[data-background='universe'] #universe{opacity:1}`;
const HEAD_CANVAS_CSS = `canvas#universe{display:none}
[data-theme='dark'] #universe{display:block;position:fixed;margin:0;padding:0;border:0;outline:0;top:0;left:0;width:100%;height:100%;pointer-events:none;z-index:1}`;
const ANZHIYU_CANVAS_CSS = `canvas#universe{display:none}
[data-theme="dark"] #universe{display:block;position:fixed;margin:0;padding:0;border:0;outline:0;left:0;top:0;width:100%;height:100%;pointer-events:none;z-index:1}`;

const compileTs = (ts) => transformSync(ts, { loader: 'ts', target: 'es2022' }).code;

async function runHarness(browser, name, { sky, canvasCss, install, dpr = 1, shots = true, trackMeteors = false, pointerStorm = false }) {
  const ctx = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: dpr, reducedMotion: 'no-preference' });
  const page = await ctx.newPage();
  await page.setContent(harnessHtml({ sky, canvasCss }));
  await page.clock.install();
  await engageEngineFrameCounter(page);
  if (trackMeteors) await engageMeteorLog(page);
  if (pointerStorm) {
    // 全程模拟鼠标在屏幕上来回划过（每帧一次 pointermove）：星流方向不应受任何影响
    await page.evaluate((w) => {
      let i = 0;
      setInterval(() => {
        i++;
        window.dispatchEvent(new PointerEvent('pointermove', { clientX: (i * 53) % w, clientY: 450 + 420 * Math.sin(i / 7), pointerType: 'mouse', bubbles: true }));
      }, 16);
    }, VIEWPORT.width);
  }
  const t0 = await page.evaluate(() => performance.now());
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
  // 等一颗流星上屏，拍一张实景
  let meteorShot = false;
  if (trackMeteors) {
    const seen = (await meteorStats(page, { sinceMs: t0 })).spawns;
    for (let i = 0; i < 900 && (await meteorStats(page, { sinceMs: t0 })).spawns <= seen; i++) await advance(100);
    await advance(250);
    meteorShot = (await meteorStats(page, { sinceMs: t0 })).spawns > seen;
    if (shots) await page.screenshot({ path: path.join(OUT, `${TAG}-${name}-meteor.png`) });
  }
  const meteors = trackMeteors ? await meteorStats(page, { sinceMs: t0 }) : null;
  if (shots) {
    await page.screenshot({ path: path.join(OUT, `${TAG}-${name}-steady.png`) });
    await canvasSnapshot(page, path.join(OUT, `${TAG}-${name}-steady-canvas.png`), sky.startsWith('#') ? sky : SITE_SKY_FLAT);
  }
  await ctx.close();

  const result = { dpr, atSettle, steady, direction, meteors, meteorShot };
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
    trackMeteors: true,
    pointerStorm: true,
    install: async (page) => {
      await page.addScriptTag({ type: 'module', content: `${compileTs(current)}\ninitStarryUniverse();` });
    },
  });
  const S = SAME_AS_ANZHIYU;
  // 没有任何"其它方向"的轨迹时比值为 null —— 视为通过
  const ratioOk = (r) => r === null || r >= S.minUpRightOverOther;
  assert('harness.complete', '当前版：完整星空，稳态下 6×4 分区每格都有星（含右上角）', restored.steady.cellsBelowMin === 0, {
    minCellStarsAvg: restored.steady.minCellStarsAvg,
    stars: restored.steady.stars,
    cells: restored.steady.cells,
  });
  assert(
    'harness.direction',
    '当前版：所有星都朝右上（三帧恒速轨迹），没有乱飞 —— 全程有鼠标来回划过也不散开',
    restored.direction.upRightRate >= S.minUpRightRate && ratioOk(restored.direction.upRightOverBestOther),
    restored.direction,
  );

  if (COMPARE_REF) {
    await runHarness(browser, `legacy-${COMPARE_REF}`, {
      sky: SITE_SKY_DARK,
      canvasCss: HEAD_CANVAS_CSS,
      trackMeteors: true,
      install: async (page) => {
        const legacy = execFileSync('git', ['show', `${COMPARE_REF}:src/lib/starry-universe.ts`], { cwd: ROOT, encoding: 'utf8' });
        await page.addScriptTag({ type: 'module', content: `${compileTs(legacy)}\ninitStarryUniverse();` });
      },
    });
  }

  const anzhiyu = await runHarness(browser, 'anzhiyu', {
    sky: ANZHIYU_SKY,
    canvasCss: ANZHIYU_CANVAS_CSS,
    trackMeteors: true,
    install: async (page) => {
      await page.addScriptTag({ content: fs.readFileSync(path.join(ROOT, 'scripts/dark_universe.js'), 'utf8') });
    },
  });

  // 对照组自检：安知鱼原版在同一仪器下必须是"全部朝右上"，否则下面的"一致"判定没有意义
  assert('anzhiyu.control', '对照组自检：安知鱼原版 dark.js 在同一仪器下星与流星全部朝右上', anzhiyu.direction.upRightRate >= S.minUpRightRate && anzhiyu.meteors.upRightShare >= 0.95, {
    direction: anzhiyu.direction,
    meteors: anzhiyu.meteors,
  });

  const slopeRange = (d) => d.slopeSpread || { n: 0, min: NaN, max: NaN };
  const rs = slopeRange(restored.direction);
  const as = slopeRange(anzhiyu.direction);
  const quadShare = (s) => {
    const q = s.quadsAll;
    const sum = q.BL + q.TL + q.BR + q.TR || 1;
    return Object.fromEntries(Object.entries(q).map(([k, v]) => [k, Number((v / sum).toFixed(3))]));
  };
  const rank = (share) => Object.entries(share).sort((a, b) => b[1] - a[1]).map(([k]) => k);
  const shareRestored = quadShare(restored.steady);
  const shareAnzhiyu = quadShare(anzhiyu.steady);
  const starRatio = restored.steady.stars.all / anzhiyu.steady.stars.all;
  assert(
    'harness.sameAsAnzhiyu',
    '与安知鱼一致：每颗星仰角各不相同（中位仰角、仰角范围一致）、星点越往右上越密（右上最密、左下最稀）、可见星数同一量级',
    Math.abs(restored.direction.medianSlopeDyOverDx - anzhiyu.direction.medianSlopeDyOverDx) <= S.medianSlopeDelta &&
      rs.min <= S.slopeMinBelow &&
      as.min <= S.slopeMinBelow &&
      rs.max >= S.slopeMaxAbove &&
      as.max >= S.slopeMaxAbove &&
      rank(shareRestored).join() === rank(shareAnzhiyu).join() &&
      starRatio >= S.starRatio[0] &&
      starRatio <= S.starRatio[1],
    {
      medianSlopeDyOverDx: { anzhiyu: anzhiyu.direction.medianSlopeDyOverDx, restored: restored.direction.medianSlopeDyOverDx },
      slopeRange: { anzhiyu: as, restored: rs },
      quadrantShare: { anzhiyu: shareAnzhiyu, restored: shareRestored },
      stars: { anzhiyu: anzhiyu.steady.stars, restored: restored.steady.stars, ratio: Number(starRatio.toFixed(2)) },
      sparsestCell: { anzhiyu: anzhiyu.steady.minCellStarsAvg, restored: restored.steady.minCellStarsAvg },
    },
  );

  const meteorRateRatio = restored.meteors.per3600Frames / anzhiyu.meteors.per3600Frames;
  assert(
    'harness.meteors',
    '与安知鱼一致：流星出现频率、同屏数量同一量级，且全部朝右上划过（实景截图 *-meteor.png）',
    meteorRateRatio >= S.meteorRateRatio[0] &&
      meteorRateRatio <= S.meteorRateRatio[1] &&
      restored.meteors.upRightShare !== null &&
      restored.meteors.upRightShare >= 0.95 &&
      restored.meteorShot &&
      anzhiyu.meteorShot,
    {
      per3600Frames: { anzhiyu: anzhiyu.meteors.per3600Frames, restored: restored.meteors.per3600Frames, ratio: Number(meteorRateRatio.toFixed(2)) },
      concurrentAvg: { anzhiyu: anzhiyu.meteors.concurrentAvg, restored: restored.meteors.concurrentAvg },
      concurrentMax: { anzhiyu: anzhiyu.meteors.concurrentMax, restored: restored.meteors.concurrentMax },
      durationFramesAvg: { anzhiyu: anzhiyu.meteors.durationFramesAvg, restored: restored.meteors.durationFramesAvg },
      upRightShare: { anzhiyu: anzhiyu.meteors.upRightShare, restored: restored.meteors.upRightShare },
      medianAngleDeg: { anzhiyu: anzhiyu.meteors.medianAngleDeg, restored: restored.meteors.medianAngleDeg },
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
  assert('hidpi.complete', '当前版 @2x：画布铺满视口，稳态下 6×4 分区每格都有星', hidpi.atSettle.canvas === `${VIEWPORT.width * 2}x${VIEWPORT.height * 2}` && hidpi.steady.cellsBelowMin === 0, {
    canvas: hidpi.atSettle.canvas,
    minCellStarsAvg: hidpi.steady.minCellStarsAvg,
  });
  assert('hidpi.direction', '当前版 @2x：星流方向同为左下→右上', hidpi.direction.upRightRate >= S.minUpRightRate && ratioOk(hidpi.direction.upRightOverBestOther), hidpi.direction);

  // 拼一张三方对照图（稳态画面）
  const names = ['restored', ...(COMPARE_REF ? [`legacy-${COMPARE_REF}`] : []), 'anzhiyu'];
  const labels = {
    restored: '当前版（安知鱼原版算法 · 逐式对齐）',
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
  // 开发服务器在依赖重新优化期间加载的页面会水合失败（@vitejs/plugin-react can't detect preamble），
  // 整段布局脚本不执行，星空画布停在默认的 300×150。检测到这种"没起来"就重新加载，最多 6 次。
  for (let attempt = 0; attempt < 6; attempt++) {
    const ready = await page
      .waitForFunction(() => {
        const c = document.getElementById('universe');
        return !!c && c.width === innerWidth && c.height === innerHeight;
      }, null, { timeout: 25000 })
      .then(() => true)
      .catch(() => false);
    if (ready) return attempt;
    report.site.reloads = (report.site.reloads || 0) + 1;
    await page.reload({ waitUntil: 'domcontentloaded', timeout: 240000 });
  }
  throw new Error(`${url} 反复水合失败（星空画布始终未初始化）`);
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
      bottomLeftNebula: /circle at 12% 88%/.test(bg.backgroundImage),
    };
  });
}

// 与安知鱼一致的层级：画布在内容之上（z-index: 1），不在毛玻璃卡片背后
const skyVisible = (f) => f && f.display !== 'none' && Number(f.opacity) >= 0.95 && f.zIndex === '1';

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
  const t0 = await page.evaluate(() => Math.round(performance.now()));
  await engageMeteorLog(page);
  const frames = await waitFrames(page, SITE_MIN_FRAMES);
  const fps = await measureFps(page);
  const facts = await canvasFacts(page);
  const live = summarize(await sample(page), MIN_STARS_PER_CELL_LIVE);
  await page.screenshot({ path: path.join(OUT, `${TAG}-${fileStem}.png`) });
  await canvasSnapshot(page, path.join(OUT, `${TAG}-${fileStem}-canvas.png`));

  // 低帧率时拉长间隔，保证每段轨迹有足够位移
  const gapMs = Math.min(20000, Math.max(1500, Math.round((TARGET_TRACK_FRAMES / Math.max(fps, 1)) * 1000)));
  const direction = await directionTest(page, (ms) => page.waitForTimeout(ms), { gapMs });
  const stepMs = Math.min(500, Math.max(100, Math.round(1500 / Math.max(fps, 1))));
  await trailComposite(page, (ms) => page.waitForTimeout(ms), path.join(OUT, `${TAG}-${fileStem}-trails.png`), { steps: 40, stepMs });
  const onScreen = await onScreenProbe(page, browser, fileStem);

  // 等一颗流星上屏，拍一张真实页面截图（最多等 40 秒）
  let meteorShot = false;
  {
    const seen = (await meteorStats(page, { sinceMs: t0 })).spawns;
    const tWait = Date.now();
    while (Date.now() - tWait < 40000 && (await meteorStats(page, { sinceMs: t0 })).spawns <= seen) await page.waitForTimeout(200);
    meteorShot = (await meteorStats(page, { sinceMs: t0 })).spawns > seen;
    if (meteorShot) await page.screenshot({ path: path.join(OUT, `${TAG}-${fileStem}-meteor.png`) });
  }
  const meteors = await meteorStats(page, { sinceMs: t0 });

  const S = SAME_AS_ANZHIYU;
  const ratioOk = (r) => r === null || r >= S.minUpRightOverOther;
  const result = { frames, fps, facts, live, direction, onScreen, meteors, meteorShot };
  report.site[key] = result;
  console.log(`\n[site:${key}] ${JSON.stringify(result)}`);
  assert(`${key}.visible`, `${key}：#universe 画布可见（opacity≈1，z-index=1 位于内容之上，与安知鱼层级一致），天空为深空渐变、无星团辉光`, skyVisible(facts) && !facts.bottomLeftNebula && facts.canvasPx === `${VIEWPORT.width}x${VIEWPORT.height}`, facts);
  assert(`${key}.complete`, `${key}：完整星空，真实页面上 6×4 分区每格都有星`, live.cellsBelowMin === 0, { minCellStars: live.minCellStars, stars: live.stars, cells: live.cellsAll });
  assert(`${key}.direction`, `${key}：所有星都朝右上（左下→右上，三帧恒速轨迹），没有乱飞`, direction.upRightRate >= S.minUpRightRate && ratioOk(direction.upRightOverBestOther), direction);
  assert(`${key}.onScreen`, `${key}：真实页面截图里看得到星点（隐藏画布后消失、恢复后复现的像素）`, onScreen.restored >= 40 && onScreen.visibleShare !== null && onScreen.visibleShare >= 0.2, onScreen);
  assert(`${key}.meteor`, `${key}：真实页面上能看到流星朝右上划过（截图 *-meteor.png）`, meteorShot && (meteors.upRightShare === null || meteors.upRightShare >= 0.95), meteors);
  return result;
}

// --motion：启用时在同一页按星空 / 纯色 / 纯色 / 星空交叉采样；停用时验证实际交付页面。
async function runMotionChecks(browser) {
  const page = await browser.newPage({ viewport: VIEWPORT, locale: 'zh-CN', deviceScaleFactor: 1 });
  page.on('pageerror', (error) => report.consoleErrors.push({ url: page.url(), pageerror: String(error) }));
  const open = async (route) => {
    await page.goto(BASE + route, { waitUntil: 'domcontentloaded', timeout: 180000 });
    for (let attempt = 0; ; attempt++) {
      const ready = await page.waitForFunction(() => {
        const button = document.getElementById('darkmode');
        return document.documentElement.classList.contains('theme-ready') && button?.closest('astro-island:not([ssr])');
      }, null, { timeout: 20000 }).catch(() => null);
      if (ready) return;
      if (attempt >= 2) throw new Error(`主题切换组件未就绪：${route}`);
      await page.reload({ waitUntil: 'domcontentloaded' });
    }
  };
  const check = async (key, theme, background) => {
    await page.waitForFunction(([t, b]) => document.documentElement.dataset.theme === t && document.documentElement.dataset.background === b, [theme, background]);
    const facts = await page.evaluate(() => ({
      canvas: document.querySelectorAll('canvas#universe').length,
      engineLoaded: performance.getEntriesByType('resource').some((entry) => entry.name.includes('/starry-universe.ts')),
      stored: localStorage.getItem('shijianus-background'),
    }));
    assert(key, `${theme} / ${background}：画布与试验开关一致`, starfieldEnabled ? facts.canvas === 1 : !facts.canvas && !facts.engineLoaded, facts);
    return facts;
  };
  await open('/');
  await check('default', 'light', 'snow');
  await toggleThemeViaNav(page);
  for (const [key, route] of [['home', '/'], ['post', '/posts/hello-world/'], ['guestbook', '/guestbook/']]) {
    if (key !== 'home') await open(route);
    await check(key, 'dark', starfieldEnabled ? 'universe' : 'clean');
    if (starfieldEnabled) await engageEngineFrameCounter(page);
    if (argv.includes('--motion')) {
      const samples = await measureBackground(page, starfieldEnabled);
      report.site[key] = samples;
      assert(`${key}.motion`, '仅星空组持续绘制星空帧', samples.every((s) => s.theme === 'dark' && [s.idle, s.scroll].every((v) => (v.starFrames > 0) === (s.mode === 'universe'))), samples);
    }
    await page.screenshot({ path: path.join(OUT, `${TAG}-${key}-dark.png`) });
  }
  if (!starfieldEnabled) {
    await page.evaluate(() => {
      localStorage.setItem('shijianus-background', 'universe');
      localStorage.setItem('shijianus-background-source', 'manual');
    });
    await open('/');
    await check('saved.dark', 'dark', 'clean');
    await toggleThemeViaNav(page);
    const saved = await check('saved.light', 'light', 'clean');
    assert('saved.preserved', '仅映射显示，不覆盖原来的手动选择', saved.stored === 'universe', saved);
    for (const id of ['snow', 'clean']) {
      await page.locator('#background-mode').evaluate((el) => el.click());
      await check(`cycle.${id}`, 'light', id);
    }
  }
  await page.close();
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
    // 滚到页脚附近：大面积露出天空，肉眼核对"星点从左下向右上流动、越往右上越密"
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

  // 4) 留言板：星空同样由 #universe 画布绘制（位于阅读栏之上，不触发毛玻璃逐帧重模糊），独立层只画雪花
  {
    const page = await ctx.newPage();
    watch(page, 'guestbook');
    await gotoReady(page, `${BASE}/guestbook/`);
    await page.waitForFunction(universeActive, null, { timeout: 30000 });
    await engageEngineFrameCounter(page);
    const f0 = await engineFrames(page);
    await page.waitForTimeout(2500);
    const gb = await page.evaluate(() => {
      const layer = document.querySelector('.gb-ambient');
      const c = document.getElementById('universe');
      return {
        theme: document.documentElement.dataset.theme,
        background: document.documentElement.dataset.background,
        ambientDots: layer ? layer.children.length : 0,
        canvasOpacity: c ? getComputedStyle(c).opacity : null,
        canvasZIndex: c ? getComputedStyle(c).zIndex : null,
      };
    });
    gb.engineFramesIn2500ms = (await engineFrames(page)) - f0;
    gb.sky = summarize(await sample(page), MIN_STARS_PER_CELL_LIVE);
    await page.screenshot({ path: path.join(OUT, `${TAG}-guestbook-dark-universe.png`) });
    report.site.guestbook = gb;
    console.log(`\n[site:guestbook] ${JSON.stringify(gb)}`);
    assert('guestbook.canvas', '留言板：星空由画布引擎绘制并在持续运行（内容之上），独立层在星海模式下不生成 DOM 星点', gb.background === 'universe' && Number(gb.canvasOpacity) >= 0.95 && gb.canvasZIndex === '1' && gb.ambientDots === 0 && gb.engineFramesIn2500ms > 0 && gb.sky.cellsBelowMin === 0, gb);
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
  // 用真实显卡启动：无头浏览器默认走软件渲染（SwiftShader），重页面只有几帧，量不出真实表现
  const browser = await chromium.launch({ headless: true, args: ['--enable-gpu', '--use-angle=d3d11', '--ignore-gpu-blocklist'] });
  try {
    if (!SKIP_HARNESS) await runHarnessSuite(browser);
    if (!SKIP_SITE) {
      if (starfieldEnabled && !argv.includes('--motion')) await runSite(browser);
      else await runMotionChecks(browser);
    }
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
