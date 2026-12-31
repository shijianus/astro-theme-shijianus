// Reproducible browser measurements against an unchanged production export.
// No resource interception, fake API responses or disabled application features.
import { createServer } from 'node:http';
import { readFileSync, writeFileSync, mkdirSync, appendFileSync, statSync, existsSync, readdirSync } from 'node:fs';
import { resolve, join, extname, sep } from 'node:path';
import { gzipSync } from 'node:zlib';
import os from 'node:os';
import { chromium } from 'playwright';

const [mode, ...args] = process.argv.slice(2);
const option = (name, fallback) => args.includes(name) ? args[args.indexOf(name) + 1] : fallback;
const round = n => Math.round(n * 100) / 100;

if (mode === 'serve') {
  const root = resolve(option('--site', 'dist'));
  const port = Number(option('--port', '47831'));
  const api = option('--api', 'http://127.0.0.1:4321');
  const cache = new Map();
  const types = { html: 'text/html; charset=utf-8', css: 'text/css', js: 'text/javascript', mjs: 'text/javascript', json: 'application/json', svg: 'image/svg+xml', woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', ico: 'image/x-icon', mp4: 'video/mp4', mp3: 'audio/mpeg', m4a: 'audio/mp4', flac: 'audio/flac', webm: 'video/webm', wasm: 'application/wasm' };
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, `http://127.0.0.1:${port}`);
      if (!['GET', 'HEAD'].includes(req.method)) return res.writeHead(405).end();
      if (url.pathname === '/__audit/control') {
        return res.writeHead(200, { 'content-type': types.html, 'cache-control': 'no-store' }).end('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>Frame control</title><main style="height:14000px;background:linear-gradient(white,#789)">Scroll control</main>');
      }
      if (url.pathname.startsWith('/api/')) {
        const upstream = await fetch(api + url.pathname + url.search, { signal: AbortSignal.timeout(12000) });
        return res.writeHead(upstream.status, { 'content-type': upstream.headers.get('content-type') || types.json, 'cache-control': 'no-store' }).end(Buffer.from(await upstream.arrayBuffer()));
      }
      let file = resolve(root, '.' + decodeURIComponent(url.pathname));
      if (file !== root && !file.startsWith(root + sep)) return res.writeHead(403).end();
      if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
      if (!existsSync(file) || !statSync(file).isFile()) return res.writeHead(404).end('Not found');
      const ext = extname(file).slice(1).toLowerCase();
      const compressed = /^(html|css|js|mjs|json|svg|txt)$/.test(ext) && /gzip/.test(req.headers['accept-encoding'] || '');
      const key = file + compressed;
      let body = cache.get(key);
      if (!body) { body = readFileSync(file); if (compressed) body = gzipSync(body); cache.set(key, body); }
      const headers = { 'content-type': types[ext] || 'application/octet-stream', 'cache-control': ext === 'html' ? 'no-cache' : file.includes(`${sep}_astro${sep}`) ? 'public, max-age=31536000, immutable' : 'public, max-age=86400', 'content-length': body.length };
      if (compressed) headers['content-encoding'] = 'gzip';
      let status = 200;
      if (req.headers.range && !compressed) {
        const match = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range);
        if (match) {
          const lo = Number(match[1]), hi = Math.min(match[2] ? Number(match[2]) : body.length - 1, body.length - 1);
          if (lo > hi) return res.writeHead(416).end();
          headers['content-range'] = `bytes ${lo}-${hi}/${body.length}`;
          headers['accept-ranges'] = 'bytes';
          body = body.subarray(lo, hi + 1); headers['content-length'] = body.length; status = 206;
        }
      }
      res.writeHead(status, headers).end(req.method === 'HEAD' ? undefined : body);
    } catch (error) { console.error(error.message); if (!res.headersSent) res.writeHead(502); res.end(); }
  });
  server.listen(port, '127.0.0.1', () => console.log(JSON.stringify({ root, url: `http://127.0.0.1:${port}`, api, pid: process.pid })));
} else if (mode === 'measure') {
  const base = option('--base', 'http://127.0.0.1:47831');
  const compare = option('--compare', '');
  const targets = compare ? [{ version: 'before', base }, { version: 'after', base: compare }] : [{ version: option('--version', 'sample'), base }];
  const out = resolve(option('--out', '../artifacts/performance-20261231-0834/before'));
  const runs = Number(option('--runs', '3'));
  const routes = option('--routes', '/,/posts/readable-geek-interfaces/,/posts/content-formats-and-markup-mastery/,/archives/,/friends/,/guestbook/,/lab/').split(',');
  const selected = option('--profiles', 'desktop,mobile').split(',');
  mkdirSync(out, { recursive: true });
  const channel = option('--channel', 'chromium');
  const browser = await chromium.launch({ headless: true, ...(channel === 'shell' ? {} : { channel }) });
  let gpu;
  try { const session = await browser.newBrowserCDPSession(); gpu = (await session.send('SystemInfo.getInfo')).gpu; await session.detach(); } catch {}
  writeFileSync(join(out, 'environment.json'), JSON.stringify({ at: new Date().toISOString(), base, targets, runs, routes, browser: browser.version(), channel, gpu, node: process.version, platform: os.platform(), release: os.release(), cpu: os.cpus()[0]?.model, logicalCpus: os.cpus().length, memoryGB: round(os.totalmem() / 2 ** 30), profiles: { desktop: { width: 1440, height: 900, dpr: 1, cpu: 1, network: 'unthrottled local/real remote' }, mobile: { width: 390, height: 844, dpr: 2, cpu: 4, downMbps: 10, upMbps: 2, latencyMs: 80 } }, cache: 'new browser context per cold navigation; service workers blocked; actual server encoding and routing; no response substitution', serverRuntime: option('--runtime', 'configured server') }, null, 2));
  const rows = [];
  try {
    for (const profile of selected) {
      const mobile = profile === 'mobile';
      for (const route of routes) for (let run = 1; run <= runs; run++) for (const target of run % 2 ? targets : [...targets].reverse()) {
        const cpuStart = os.cpus().map(c => c.times);
        const memoryFreeGB = round(os.freemem() / 2 ** 30);
        const context = await browser.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 }, deviceScaleFactor: mobile ? 2 : 1, isMobile: mobile, hasTouch: mobile, locale: 'zh-CN', colorScheme: 'light', serviceWorkers: 'block' });
        const page = await context.newPage();
        const errors = [], failed = [], responses = [];
        page.on('pageerror', e => errors.push(e.message));
        page.on('requestfailed', req => failed.push({ url: req.url(), type: req.resourceType(), error: req.failure()?.errorText }));
        page.on('response', res => { if (res.status() >= 400) responses.push({ url: res.url(), status: res.status() }); });
        const cdp = await context.newCDPSession(page);
        if (mobile) {
          await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
          await cdp.send('Network.enable');
          await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 80, downloadThroughput: 10e6 / 8, uploadThroughput: 2e6 / 8, connectionType: 'cellular4g' });
        }
        await context.addInitScript(() => {
          const data = window.__audit = { lcp: [], shifts: [], tasks: [], loaf: [], events: [], images: [], checkpoints: [] };
          const imageLoads = new WeakMap();
          window.addEventListener('load', ({ target }) => {
            if (target instanceof HTMLImageElement) imageLoads.set(target, { src: target.currentSrc || target.src, time: performance.now() });
          }, true);
          for (const type of ['largest-contentful-paint', 'layout-shift', 'longtask', 'long-animation-frame', 'event']) {
            if (!PerformanceObserver.supportedEntryTypes.includes(type)) continue;
            new PerformanceObserver(list => {
              for (const e of list.getEntries()) {
                if (type === 'largest-contentful-paint') data.lcp.push({ time: e.startTime, url: e.url, element: e.element?.tagName + '.' + e.element?.className, size: e.size });
                if (type === 'layout-shift' && !e.hadRecentInput) data.shifts.push({ time: e.startTime, value: e.value, sources: e.sources?.map(s => s.node?.tagName + '.' + s.node?.className) });
                if (type === 'longtask') data.tasks.push({ start: e.startTime, duration: e.duration });
                if (type === 'long-animation-frame') data.loaf.push({ start: e.startTime, duration: e.duration, blocking: e.blockingDuration, scripts: e.scripts?.map(s => ({ src: s.sourceURL, fn: s.sourceFunctionName, duration: s.duration, layout: s.forcedStyleAndLayoutDuration })) });
                if (type === 'event' && e.interactionId) data.events.push({ type: e.name, id: e.interactionId, start: e.startTime, duration: e.duration, delay: e.processingStart - e.startTime, handler: e.processingEnd - e.processingStart });
              }
            }).observe({ type, buffered: true, ...(type === 'event' ? { durationThreshold: 16 } : {}) });
          }
          const visible = i => { const r = i.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.top < innerHeight && r.bottom > 0 && i.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && !i.closest('#loading-box'); };
          const shot = () => ({ time: performance.now(), images: [...document.images].filter(visible).map(i => ({ src: i.currentSrc || i.src, alt: i.alt, ready: i.complete && i.naturalWidth > 0, width: Math.round(i.getBoundingClientRect().width), natural: i.naturalWidth, fallback: i.dataset.fallbackApplied || null })) });
          for (const ms of [1000, 2500, 5000]) setTimeout(() => data.checkpoints.push(shot()), ms);
          document.addEventListener('DOMContentLoaded', () => {
            const initial = [...document.images].filter(visible);
            data.initialImageCount = initial.length;
            const tick = () => {
              const pending = initial.filter(i => !i.complete || !i.naturalWidth);
              if (!pending.length) {
                const fcp = performance.getEntriesByName('first-contentful-paint')[0]?.startTime || 0;
                data.imageReadinessObservedAt = performance.now();
                data.initialImagesReady = Math.max(fcp, ...initial.map(img => {
                  const src = img.currentSrc || img.src, event = imageLoads.get(img);
                  const loaded = event?.src === src ? event.time : performance.getEntriesByName(src).at(-1)?.responseEnd || performance.now();
                  const painted = data.lcp.filter(e=>e.url===src).at(-1)?.time || 0;
                  return Math.max(loaded, painted);
                }));
                return;
              }
              if (performance.now() < 15000) requestAnimationFrame(tick);
            };
            requestAnimationFrame(tick);
          }, { once: true });
        });
        let status = null, navigationError = null;
        try { status = (await page.goto(target.base + route, { waitUntil: 'domcontentloaded', timeout: 45000 }))?.status(); }
        catch (e) { navigationError = e.message; }
        try {
          await page.evaluate(() => new Promise(r => setTimeout(r, Math.max(0, 5500 - performance.now()))));
          const label = `${target.version}-${profile}-${route.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '') || 'home'}-${run}`;
          if (run === 1) await page.screenshot({ path: join(out, `${label}.png`) });
          const load = await page.evaluate(() => {
            const n = performance.getEntriesByType('navigation')[0];
            const resources = performance.getEntriesByType('resource').map(e => ({ url: e.name, type: e.initiatorType, start: e.startTime, duration: e.duration, end: e.responseEnd, transfer: e.transferSize, encoded: e.encodedBodySize, decoded: e.decodedBodySize, status: e.responseStatus }));
            const shifts = window.__audit.shifts;
            let cls = 0, sum = 0, first = -Infinity, last = -Infinity;
            for (const s of shifts) { if (s.time - last >= 1000 || s.time - first >= 5000) { first = s.time; sum = 0; } last = s.time; cls = Math.max(cls, sum += s.value); }
            return { ttfb: n?.responseStart, htmlEnd: n?.responseEnd, dcl: n?.domContentLoadedEventEnd, load: n?.loadEventEnd, htmlBytes: n?.transferSize, htmlDecoded: n?.decodedBodySize, fcp: performance.getEntriesByName('first-contentful-paint')[0]?.startTime, lcp: window.__audit.lcp.at(-1)?.time, cls, initialImagesReady: window.__audit.initialImagesReady ?? null, initialImageCount: window.__audit.initialImageCount, transferBytes: (n?.transferSize || 0) + resources.reduce((s, e) => s + e.transfer, 0), nodeCount: document.getElementsByTagName('*').length, scrollHeight: document.documentElement.scrollHeight, animations: document.getAnimations().length, background: document.documentElement.dataset.background, budget: document.documentElement.dataset.motionBudget, visibility: document.visibilityState, metrics: window.__audit, resources };
          });
          const scroll = await page.evaluate(async () => {
            const gaps = [], positions = [];
            const frame = () => new Promise(r => requestAnimationFrame(r));
            const distance = Math.min(1800, document.documentElement.scrollHeight - innerHeight);
            let last = await frame(); const start = last;
            for (let i = 1; i <= 150; i++) {
              window.scrollTo({ top: distance * (1 - Math.abs(i / 75 - 1)), behavior: 'instant' });
              const now = await frame(); gaps.push(now - last); positions.push(scrollY); last = now;
            }
            const sorted = [...gaps].sort((a, b) => a - b);
            return { fps: 1000 * gaps.length / (last - start), p95: sorted[Math.ceil(sorted.length * .95) - 1], max: sorted.at(-1), over50: gaps.filter(n => n > 50.5).length, frames: gaps.length, travel: Math.max(...positions) - Math.min(...positions), gaps };
          });
          const interaction = {};
          let nativeScroll;
          if (args.includes('--wheel')) {
            await page.evaluate(() => {
              const sample = window.__nativeScroll = { active: true, times: [], positions: [] };
              requestAnimationFrame(function tick(t) { if (!sample.active) return; sample.times.push(t); sample.positions.push(scrollY); requestAnimationFrame(tick); });
            });
            for (const dy of [450, 450, 450, -450, -450, -450]) { await page.mouse.wheel(0,dy); await page.waitForTimeout(200); }
            nativeScroll = await page.evaluate(() => {
              const s=window.__nativeScroll;s.active=false;
              const gaps=s.times.slice(1).map((t,i)=>t-s.times[i]),sorted=[...gaps].sort((a,b)=>a-b);
              return {fps:1000*gaps.length/(s.times.at(-1)-s.times[0]),p95:sorted[Math.ceil(sorted.length*.95)-1],max:sorted.at(-1),travel:Math.max(...s.positions)-Math.min(...s.positions),gaps};
            });
          }
          if (route === '/' && !mobile) {
            try {
              const box = await page.locator('#search-button a').boundingBox();
              if (!box) throw Error('Search button is not visible');
              const start = await page.evaluate(() => performance.now());
              await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
              const field = page.locator('#local-search.show input');
              await field.waitFor({ state: 'visible', timeout: 5000 });
              interaction.searchOpenMs = (await page.evaluate(() => performance.now())) - start;
              const typing = await page.evaluate(() => performance.now());
              await field.fill('Markdown');
              await page.waitForFunction(() => document.querySelectorAll('#local-search .search-result-item').length > 0, null, { timeout: 5000 });
              interaction.searchResultsMs = (await page.evaluate(() => performance.now())) - typing;
              await field.press('Escape');
            } catch (e) { interaction.error = e.message; }
          }
          const after = await page.evaluate(() => ({ theme: document.documentElement.dataset.theme, background: document.documentElement.dataset.background, budget: document.documentElement.dataset.motionBudget, events: window.__audit.events, allImages: [...document.images].map(i => { const r = i.getBoundingClientRect(); return { src: i.currentSrc || i.src, srcset: i.srcset, alt: i.alt, loading: i.loading, complete: i.complete, natural: i.naturalWidth, width: r.width, height: r.height, top: r.top, fallback: i.dataset.fallbackApplied || null }; }) }));
          const cpuEnd = os.cpus().map(c => c.times);
          let total = 0, idle = 0;
          cpuEnd.forEach((t,i) => { for (const key of Object.keys(t)) total += t[key] - cpuStart[i][key]; idle += t.idle - cpuStart[i].idle; });
          const host = { cpuBusyPercent: round(100 * (1 - idle / total)), memoryFreeGB, memoryFreeEndGB: round(os.freemem()/2**30) };
          const row = { at: new Date().toISOString(), version: target.version, profile, route, run, status, navigationError, host, load, scroll, nativeScroll, interaction, after, errors, failed, responses };
          rows.push(row); appendFileSync(join(out, 'samples.ndjson'), JSON.stringify(row) + '\n');
          console.log(JSON.stringify({ version: target.version, profile, route, run, status, host, fcp: round(load.fcp), lcp: round(load.lcp), images: load.initialImagesReady === null ? null : round(load.initialImagesReady), load: round(load.load), KB: round(load.transferBytes / 1024), cls: round(load.cls), fps: round(scroll.fps), p95: round(scroll.p95), max: round(scroll.max), wheelFps: nativeScroll ? round(nativeScroll.fps) : null, wheelP95: nativeScroll ? round(nativeScroll.p95) : null, errors: errors.length, failures: failed.length }));
        } catch (e) { const row = { profile, route, run, status, navigationError, error: e.message, errors, failed, responses }; rows.push(row); appendFileSync(join(out, 'samples.ndjson'), JSON.stringify(row) + '\n'); console.error(JSON.stringify(row)); }
        await context.close();
      }
    }
  } finally { await browser.close(); }
  const median = a => { a = a.filter(Number.isFinite).sort((a,b) => a-b); return a.length ? round(a[Math.floor(a.length / 2)]) : null; };
  const groups = [];
  for (const target of targets) for (const profile of selected) for (const route of routes) {
    const samples = rows.filter(r => r.version === target.version && r.profile === profile && r.route === route && r.load);
    const metric = fn => median(samples.map(fn));
    groups.push({ version: target.version, profile, route, n: samples.length, fcp: metric(r=>r.load.fcp), lcp: metric(r=>r.load.lcp), imagesReady: metric(r=>r.load.initialImagesReady), load: metric(r=>r.load.load), transferKB: metric(r=>r.load.transferBytes/1024), cls: metric(r=>r.load.cls), scrollFps: metric(r=>r.scroll.fps), scrollP95: metric(r=>r.scroll.p95), scrollMax: Math.max(...samples.map(r=>r.scroll.max)), nativeScrollFps: metric(r=>r.nativeScroll?.fps), nativeScrollP95: metric(r=>r.nativeScroll?.p95), searchOpenMs: metric(r=>r.interaction.searchOpenMs), searchResultsMs: metric(r=>r.interaction.searchResultsMs), eventLatencyMax: Math.max(0,...samples.flatMap(r=>r.after.events.map(e=>e.duration))), hostBusyPercent: metric(r=>r.host.cpuBusyPercent), failedRequests: samples.reduce((n,r)=>n+r.failed.length,0), pageErrors: samples.reduce((n,r)=>n+r.errors.length,0) });
  }
  writeFileSync(join(out, 'summary.json'), JSON.stringify(groups, null, 2));
  console.log('SUMMARY', JSON.stringify(groups));
  const invalid = rows.filter(row => row.status !== 200 || row.error || row.navigationError ||
    row.errors?.length || row.failed?.length || row.responses?.length || row.interaction?.error);
  if (invalid.length) {
    writeFileSync(join(out, 'failures.json'), JSON.stringify(invalid, null, 2));
    console.error(`FAIL: ${invalid.length} samples contain navigation, network, runtime or interaction errors.`);
    process.exitCode = 1;
  }
} else {
  console.log('Usage: node scripts/performance-audit.mjs serve --site <static-export> --port 47831; measure --base <url> --out <dir> [--runs 3] [--profiles desktop,mobile] [--routes /,/archives/]');
}
