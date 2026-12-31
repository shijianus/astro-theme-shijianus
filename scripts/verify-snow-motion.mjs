import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { build } from 'esbuild';

// Drive the real renderer with a deterministic frame clock, not the host's refresh rate.
const bundle = await build({
  entryPoints: [fileURLToPath(new URL('../src/components/ThemeUniverse.tsx', import.meta.url))],
  bundle: true, write: false, format: 'iife', globalName: 'snow',
});

function canvas() {
  const positions = new Map();
  const context = {
    setTransform() {}, save() {}, restore() {}, rotate() {},
    createLinearGradient: () => ({ addColorStop() {} }),
    clearRect: () => positions.clear(),
    translate(x, y) { this.y = y; },
    fill(path) { positions.set(path, this.y); },
  };
  return { style: {}, positions, getContext: () => context };
}

const layers = {
  'theme-snow-universe': canvas(),
  'theme-snow-mid': canvas(),
  'theme-snow-foreground': canvas(),
};
const dataset = { background: 'snow', motionBudget: 'pending' };
const motion = Object.assign(new EventTarget(), { matches: false });
const document = Object.assign(new EventTarget(), {
  documentElement: { dataset }, hidden: false, getElementById: id => layers[id],
});
let now = 0;
let nextId = 0;
const timers = new Map();
const frames = new Map();
const window = Object.assign(new EventTarget(), {
  innerWidth: 1280, innerHeight: 800, devicePixelRatio: 2,
  matchMedia: () => motion,
  setTimeout(callback, delay) { timers.set(++nextId, { callback, due: now + delay }); return nextId; },
  clearTimeout: id => timers.delete(id),
});
let updateState;
const cleanup = runInNewContext(`${bundle.outputFiles[0].text}\nsnow.initThemeUniverse()`, {
  document, window, setTimeout: window.setTimeout, performance: { now: () => now },
  MutationObserver: class {
    constructor(callback) { updateState = callback; }
    observe() {} disconnect() {}
  },
  Path2D: class { arc() {} moveTo() {} quadraticCurveTo() {} closePath() {} },
  requestAnimationFrame(callback) { frames.set(++nextId, callback); return nextId; },
  cancelAnimationFrame: id => frames.delete(id),
});

function tick(ms = 17, deliverFrames = true) {
  const budget = dataset.motionBudget;
  const end = now + ms;
  const pending = [...frames];
  while (timers.size) {
    const [id, timer] = [...timers].sort((a, b) => a[1].due - b[1].due)[0];
    if (timer.due > end) break;
    now = timer.due;
    timers.delete(id);
    timer.callback();
  }
  now = end;
  if (deliverFrames) {
    for (const [id, callback] of pending) {
      if (frames.delete(id)) callback(now);
    }
  }
  if (budget !== dataset.motionBudget) updateState();
  assert.ok(frames.size <= 1, 'only one snow loop may be pending');
}

function checkFalling(label, { scrolling = false, deliverFrames = true } = {}) {
  tick(50, deliverFrames);
  const before = new Map(Object.values(layers).flatMap(layer => [...layer.positions]));
  assert.ok(before.size, `${label}: no flakes painted`);
  for (let i = 0; i < 30; i++) {
    if (scrolling) window.dispatchEvent(new Event('scroll'));
    tick(17, deliverFrames);
  }
  const moved = Object.values(layers).flatMap(layer => [...layer.positions])
    .filter(([path, y]) => y > before.get(path)).length;
  console.log(`${label}: ${moved}/${before.size} flakes moved down in 510 ms`);
  assert.ok(moved > before.size / 2, `${label}: snow stopped falling`);
}

tick(650, false);
checkFalling('stalled startup probe', { deliverFrames: false });
assert.equal(dataset.motionBudget, 'pending', 'do not override the layout probe');
dataset.motionBudget = 'limited';
updateState();
checkFalling('limited startup');
assert.equal(layers['theme-snow-mid'].style.opacity, '1');
delete dataset.motionBudget;
updateState();
checkFalling('normal');
checkFalling('continuous scroll', { scrolling: true });
assert.equal(dataset.motionBudget, undefined, 'intentional throttling is not a slow device');
for (let i = 0; i < 30; i++) tick();
for (let i = 0; i < 6; i++) tick(50);
assert.equal(dataset.motionBudget, 'limited');
checkFalling('runtime downgrade');

document.hidden = true;
document.dispatchEvent(new Event('visibilitychange'));
assert.equal(frames.size, 0);
assert.equal(timers.size, 0, 'no fallback in a hidden tab');
document.hidden = false;
document.dispatchEvent(new Event('visibilitychange'));
checkFalling('tab restored');
motion.matches = true;
motion.dispatchEvent(new Event('change'));
tick(50);
assert.ok(layers['theme-snow-universe'].positions.size, 'keep a still frame for reduced motion');
assert.equal(frames.size, 0);
motion.matches = false;
motion.dispatchEvent(new Event('change'));
checkFalling('motion re-enabled');
dataset.background = 'clean';
updateState();
tick(400);
assert.equal(frames.size + timers.size, 0, 'clean mode shuts down the renderer');
dataset.background = 'snow';
updateState();
checkFalling('snow reselected');
cleanup();
assert.equal(frames.size + timers.size, 0, 'cleanup cancels both scheduling paths');
