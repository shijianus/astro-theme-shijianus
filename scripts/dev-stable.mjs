#!/usr/bin/env node
// A stable front door for the local site, on http://127.0.0.1:4399 by default.
//
//   npm run dev:stable                  run it in the foreground
//   npm run dev:stable -- --detach      hand it to a background process and return
//   npm run dev:stable -- --status      print the health of the running supervisor
//
// The supervisor owns the port. `astro dev` runs behind it on a private port and is started,
// watched and restarted here. While Astro is starting or restarting, a page navigation gets a
// holding page that reloads itself and API calls get 503 JSON, so the address never shows a dead
// connection. Once Astro is ready, traffic is proxied untouched, Vite's WebSocket included, and
// the invariants the guestbook rests on are verified live at /__dev/health.
import { spawn, spawnSync } from 'node:child_process';
import { createServer, request as httpRequest } from 'node:http';
import { appendFileSync, mkdirSync } from 'node:fs';
import { connect, createServer as createNetServer } from 'node:net';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SERVICE = 'astro-dev-stable';
const REPO = resolve(fileURLToPath(new URL('../', import.meta.url)));
const LOG_DIR = process.env.DEV_STABLE_LOG_DIR || join(REPO, '.wrangler', 'dev-stable');
const HEALTH_PATH = '/__dev/health';
const WELCOME_ID = 'pinned_welcome_official';
const PAGE_MARKER = 'id="guestbook-dashboard"';
// Routes the guestbook calls that must always answer JSON; an HTML page here means a dev
// middleware was removed and the browser would be handed a 404 document instead of data.
const JSON_ROUTES = ['/api/upload-image', '/api/auth/config'];
const STARTUP_LIMIT_MS = 10 * 60 * 1000;
const WINDOWS = process.platform === 'win32';

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const index = args.indexOf(name);
  if (index === -1) return fallback;
  const next = args[index + 1];
  return next && !next.startsWith('--') ? next : true;
};
const HOST = '127.0.0.1';
const PORT = Number(option('--port', process.env.DEV_STABLE_PORT) || 4399);
const ORIGIN = `http://${HOST}:${PORT}`;
const ASTRO = join(REPO, 'node_modules', 'astro', 'bin', 'astro.mjs');
// Astro allows one dev server per project. The backend respects that lock like any `astro dev`;
// `--ignore-lock` opts out of it explicitly, the same way it does for Astro itself.
const BACKEND = process.env.DEV_STABLE_BACKEND
  ? JSON.parse(process.env.DEV_STABLE_BACKEND)
  : [process.execPath, ASTRO, 'dev', '--host', HOST, '--port', '{port}', ...(args.includes('--ignore-lock') ? ['--ignore-lock'] : [])];
// The official way to release the lock; tests point it at a recording stand-in.
const LOCK_STOP = process.env.DEV_STABLE_LOCK_STOP ? JSON.parse(process.env.DEV_STABLE_LOCK_STOP) : [process.execPath, ASTRO, 'dev', 'stop'];
const LOCK_REFUSED = /Another astro dev server is already running/;

mkdirSync(LOG_DIR, { recursive: true });
const log = (message) => {
  const line = `${new Date().toISOString()} ${message}`;
  console.log(line);
  try { appendFileSync(join(LOG_DIR, 'supervisor.log'), `${line}\n`); } catch { /* logging must never stop the supervisor */ }
};
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const run = (command, commandArgs, timeout = 20000) => spawnSync(command, commandArgs, { encoding: 'utf8', windowsHide: true, timeout });

const state = {
  child: null, serverPid: 0, port: 0, ready: false, generation: 0, owned: false,
  startedAt: 0, readyAt: 0, restarts: 0, failures: 0, lastExit: null, restartTimer: null, stopping: false,
};

// ---------------------------------------------------------------------------------------------
// Local facts: who owns a port, what a process is, and a plain GET against a local port.
// ---------------------------------------------------------------------------------------------
async function portOwner(port) {
  if (WINDOWS) {
    const out = run('netstat', ['-ano', '-p', 'tcp'], 5000);
    for (const line of String(out.stdout || '').split(/\r?\n/)) {
      const columns = line.trim().split(/\s+/);
      if (columns[0] === 'TCP' && columns[1]?.endsWith(`:${port}`) && columns[3] === 'LISTENING') {
        const pid = Number(columns[4]);
        if (Number.isInteger(pid) && pid > 0) return pid;
      }
    }
    return 0;
  }
  const out = WINDOWS
    ? run('powershell', ['-NoProfile', '-Command', `(Get-NetTCPConnection -LocalPort ${port} -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1).OwningProcess`])
    : run('lsof', ['-nP', `-iTCP:${port}`, '-sTCP:LISTEN', '-t']);
  const pid = Number(String(out.stdout || '').trim().split(/\s+/)[0]);
  return Number.isInteger(pid) && pid > 0 ? pid : 0;
}

function commandLineOf(pid) {
  const out = WINDOWS
    ? run('powershell', ['-NoProfile', '-Command', `(Get-CimInstance Win32_Process -Filter "ProcessId=${pid}").CommandLine`], 5000)
    : run('ps', ['-o', 'command=', '-p', String(pid)]);
  return String(out.stdout || '').trim();
}

function killTree(pid) {
  if (WINDOWS) run('taskkill', ['/PID', String(pid), '/T', '/F']);
  else { try { process.kill(pid, 'SIGKILL'); } catch { /* already gone */ } }
}

const freePort = () => new Promise((done, reject) => {
  const probe = createNetServer();
  probe.unref();
  probe.on('error', reject);
  probe.listen(0, HOST, () => {
    const { port } = probe.address();
    probe.close(() => done(port));
  });
});

const get = (port, path, timeoutMs = 30000) => new Promise((done, reject) => {
  const size = (chunks) => chunks.reduce((total, chunk) => total + chunk.length, 0);
  const req = httpRequest({ host: HOST, port, path, method: 'GET', timeout: timeoutMs, headers: { 'X-Dev-Stable-Probe': '1' } }, (res) => {
    const chunks = [];
    res.on('data', (chunk) => { if (size(chunks) < 8e6) chunks.push(chunk); });
    res.on('end', () => done({ status: res.statusCode, type: res.headers['content-type'] || '', text: Buffer.concat(chunks).toString('utf8') }));
    res.on('error', reject);
  });
  req.on('timeout', () => req.destroy(new Error(`no answer within ${Math.round(timeoutMs / 1000)} s`)));
  req.on('error', reject);
  req.end();
});

const fetchHealth = async (timeout = 8000) => JSON.parse((await get(PORT, HEALTH_PATH, timeout)).text);

// ---------------------------------------------------------------------------------------------
// Backend lifecycle
// ---------------------------------------------------------------------------------------------
async function startBackend(reason) {
  if (state.stopping) return;
  clearTimeout(state.restartTimer);
  state.port = await freePort();
  state.ready = false;
  state.readyAt = 0;
  state.startedAt = Date.now();
  const [command, ...rest] = BACKEND;
  // The wrapper reports the server's own pid and leaves together with this process.
  const child = spawn(process.execPath, [join(REPO, 'scripts', 'dev-stable-backend.mjs'), command, ...rest.map((part) => String(part).replaceAll('{port}', String(state.port)))], {
    cwd: REPO,
    env: { ...process.env, ASTRO_DEV_PUBLIC_PORT: String(PORT) },
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    detached: !WINDOWS,
    windowsHide: true,
  });
  state.child = child;
  state.serverPid = child.pid;
  child.on('message', (message) => {
    if (message?.type === 'started' && Number.isInteger(message.pid)) state.serverPid = message.pid;
  });
  log(`backend starting: port ${state.port}${reason ? ` (${reason})` : ''}`);
  let announced = '';
  let lockRefused = false;
  const record = (chunk) => {
    try { appendFileSync(join(LOG_DIR, 'backend.log'), chunk); } catch { /* the log is a courtesy */ }
    try { process.stdout.write(chunk); } catch { /* detached: there is nowhere to show it */ }
    announced += chunk.toString();
    if (LOCK_REFUSED.test(announced)) lockRefused = true;
    const found = /Local\b[^\n]*?https?:\/\/127\.0\.0\.1:(\d+)/.exec(announced);
    if (found && Number(found[1]) !== state.port) {
      log(`backend listens on ${found[1]} instead of ${state.port}; following it`);
      state.port = Number(found[1]);
    }
  };
  child.stdout.on('data', record);
  child.stderr.on('data', record);
  child.on('error', (error) => log(`backend could not be started: ${error.message}`));
  child.on('exit', (code, signal) => {
    if (state.child !== child) return;
    const hadBeenReady = state.ready;
    state.child = null;
    state.ready = false;
    state.lastExit = { code, signal, at: new Date().toISOString(), lockRefused };
    log(`backend exited: code ${code ?? '-'}, signal ${signal ?? '-'}`);
    if (code !== 0 && lockRefused && !state.stopping) settleLock();
    if (!state.stopping) scheduleRestart(hadBeenReady);
  });
  await waitForReadiness();
}

// Astro's dev lock decides which dev server a project has. A server that was already running when
// this supervisor arrived is somebody's and is left alone. One that replaced a backend this
// supervisor had serving was put there by `astro dev --force`, and is asked to leave through
// Astro's own command, so the stable address comes back by itself.
function settleLock() {
  if (!state.owned) {
    log("Astro's dev lock is held by another dev server of this project; it is left alone. Stop it (\"npx astro dev stop\") or start the supervisor with --ignore-lock to run alongside.");
    return;
  }
  log('another dev server took the project lock away from this one; reclaiming it');
  run(LOCK_STOP[0], LOCK_STOP.slice(1));
}

// Vite itself is the readiness signal: whatever else answers on the private port is not this site.
async function waitForReadiness() {
  const generation = ++state.generation;
  const limit = Date.now() + STARTUP_LIMIT_MS;
  while (generation === state.generation && state.child && !state.ready) {
    try {
      const client = await get(state.port, '/@vite/client', 30000);
      if (client.status === 200 && /javascript/.test(client.type)) {
        state.ready = true;
        state.readyAt = Date.now();
        state.owned = true;
        state.failures = 0;
        log(`backend ready after ${Math.round((state.readyAt - state.startedAt) / 1000)} s; serving ${ORIGIN}`);
        setTimeout(() => { if (state.ready) void runChecks().then(reportBroken); }, 5000).unref();
        return;
      }
    } catch { /* not listening yet */ }
    if (Date.now() > limit) return killBackend(`not ready after ${STARTUP_LIMIT_MS / 60000} minutes`);
    await sleep(1000);
  }
}

function scheduleRestart(hadBeenReady) {
  // A backend that served for a while resets the backoff; a crashing one is waited for longer each time.
  if (hadBeenReady && Date.now() - state.readyAt > 60000) state.failures = 0;
  state.failures += 1;
  state.restarts += 1;
  const delay = Math.min(30000, 1000 * 2 ** (state.failures - 1));
  log(`backend restart ${state.restarts} in ${delay} ms`);
  state.restartTimer = setTimeout(() => { void launch(`restart ${state.restarts}`); }, delay);
}

// A backend that cannot even be spawned is retried like one that exits.
const launch = (reason) => startBackend(reason).catch((error) => {
  log(`backend start failed: ${error?.stack || error}`);
  if (!state.stopping) scheduleRestart(false);
});

function killBackend(reason) {
  const child = state.child;
  if (!child) return;
  log(`stopping backend pid ${child.pid}: ${reason}`);
  state.generation += 1;
  if (WINDOWS) killTree(child.pid);
  else { try { process.kill(-child.pid, 'SIGTERM'); } catch { child.kill('SIGKILL'); } }
}

// ---------------------------------------------------------------------------------------------
// Invariants, verified against the live backend
// ---------------------------------------------------------------------------------------------
async function runChecks() {
  const results = [];
  const at = Date.now();
  const record = (name, ok, detail = '') => results.push({ name, ok, ms: Date.now() - at, ...(detail ? { detail } : {}) });
  record('backend ready', state.ready && Boolean(state.child), state.child ? `pid ${state.serverPid}, port ${state.port}` : 'not running');
  if (state.ready) {
    try {
      const page = await get(state.port, '/guestbook/', 60000);
      record('guestbook page', page.status === 200 && page.text.includes(PAGE_MARKER), `HTTP ${page.status}`);
    } catch (error) { record('guestbook page', false, error.message); }
    const api = async (name, route, passes) => {
      try {
        const res = await get(state.port, route, 60000);
        const data = res.type.includes('application/json') ? JSON.parse(res.text) : null;
        record(name, res.status === 200 && Boolean(data) && passes(data), data ? '' : `HTTP ${res.status}, ${res.type || 'no content-type'}`);
      } catch (error) { record(name, false, error.message); }
    };
    await api('official thread', `/api/gestures?id=${WELCOME_ID}&trackView=0`, (data) => data.ok === true && data.gesture?.id === WELCOME_ID && Array.isArray(data.subGestures));
    await api('board lists it', '/api/comments?slug=guestbook&sort=new', (data) => data.ok === true && Array.isArray(data.comments) && data.comments.some((row) => row.id === WELCOME_ID));
    for (const route of JSON_ROUTES) {
      try {
        const res = await get(state.port, route, 30000);
        record(`JSON route ${route}`, res.type.includes('application/json'), `HTTP ${res.status}, ${res.type || 'no content-type'}`);
      } catch (error) { record(`JSON route ${route}`, false, error.message); }
    }
  }
  return results;
}

const failedNames = (results) => results.filter((result) => !result.ok).map((result) => result.name);

function hintFor(results) {
  const failed = failedNames(results);
  if (!failed.length) return '';
  if (!state.ready && state.lastExit?.lockRefused) {
    return "Astro's dev lock is held by another dev server of this project, so this one cannot start. Stop it (\"npx astro dev stop\") or start the supervisor with --ignore-lock to run alongside.";
  }
  if (failed.includes('backend ready')) return 'The Astro dev server is down. It is restarted by itself; backend.log says why it left.';
  if (failed.some((name) => name.startsWith('JSON route'))) return 'An API route lost its dev middleware and answers with an HTML page. See the dev integrations in astro.config.mjs.';
  if (failed.includes('official thread') || failed.includes('board lists it')) return 'The guestbook data invariant is broken. Run "node scripts/verify-guestbook-local.mjs" for the exact cause.';
  return 'The guestbook page itself does not render. Open it in a browser to read the error overlay.';
}

// A broken invariant is reported, never papered over by restarting a backend the developer may be
// working in: a restart cannot fix code, and it would take the site away mid-edit. Only a process
// that actually exits is replaced.
let reportedFailure = '';
function reportBroken(results) {
  const failed = failedNames(results).join(', ');
  if (failed === reportedFailure) return;
  if (failed) log(`SELF-CHECK FAILED: ${failed}. ${hintFor(results)}`);
  else log('self-check recovered: every check passes again');
  reportedFailure = failed;
}

// ---------------------------------------------------------------------------------------------
// The front door
// ---------------------------------------------------------------------------------------------
const HOP_BY_HOP = new Set(['connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization', 'te', 'trailer', 'transfer-encoding', 'upgrade', 'proxy-connection']);
const passThrough = (headers) => Object.fromEntries(Object.entries(headers).filter(([name]) => !HOP_BY_HOP.has(name.toLowerCase())));
const escapeHtml = (value) => String(value).replace(/[&<>"]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[char]));

const HOLDING_PAGE = (elapsedFrom) => `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="refresh" content="3"><title>本地站点正在启动</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0f1118;color:#e6e8ef;font:15px/1.6 system-ui,-apple-system,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif}main{max-width:560px;padding:32px;text-align:center}h1{font-size:20px;margin:0 0 8px}p{margin:4px 0;color:#a9afc4}code{color:#9ecbff;word-break:break-all}</style>
</head><body><main><h1>本地站点正在启动</h1>
<p>已等待 <span id="seconds">0</span> 秒。页面会自动刷新，无需操作；冷启动通常需要一到两分钟。</p>
<p>The local dev server is starting. This page reloads by itself.</p>
<p><code id="path"></code></p><p>状态：<code>${escapeHtml(ORIGIN)}${HEALTH_PATH}</code></p></main>
<script>document.getElementById('path').textContent=location.href;var started=${elapsedFrom};
var tick=function(){document.getElementById('seconds').textContent=Math.max(0,Math.round((Date.now()-started)/1000))};tick();setInterval(tick,1000);</script>
</body></html>`;

function hold(req, res) {
  const pathname = (req.url || '/').split('?')[0];
  const wantsHtml = (req.headers.accept || '').includes('text/html');
  const send = (status, type, body, extra = {}) => {
    if (res.headersSent) { res.end(); return; }
    res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store', 'retry-after': '3', 'access-control-allow-origin': '*', ...extra });
    res.end(body);
  };
  if (pathname.startsWith('/api/') || !wantsHtml || (req.method !== 'GET' && req.method !== 'HEAD')) {
    return send(503, 'application/json; charset=utf-8', JSON.stringify({ ok: false, error: 'Local dev server is starting', retryAfter: 3 }));
  }
  send(503, 'text/html; charset=utf-8', HOLDING_PAGE(state.startedAt));
}

function forward(req, res) {
  const upstream = httpRequest({ host: HOST, port: state.port, method: req.method, path: req.url, headers: passThrough(req.headers) }, (answer) => {
    if (res.destroyed) return answer.destroy();
    try {
      res.writeHead(answer.statusCode ?? 502, answer.statusMessage, passThrough(answer.headers));
    } catch {
      res.writeHead(answer.statusCode ?? 502, passThrough(answer.headers));
    }
    answer.on('error', (error) => res.destroy(error));
    answer.pipe(res);
  });
  upstream.on('error', (error) => {
    if (res.headersSent) { res.destroy(error); return; }
    log(`backend unreachable while forwarding ${req.method} ${req.url}: ${error.message}`);
    state.ready = false;
    hold(req, res);
  });
  req.pipe(upstream);
}

const server = createServer((req, res) => {
  if ((req.url || '/').split('?')[0] === HEALTH_PATH) {
    return void runChecks().then(async (checks) => {
      reportBroken(checks);
      const payload = {
        service: SERVICE,
        ok: checks.every((check) => check.ok),
        repo: REPO,
        pid: process.pid,
        port: PORT,
        url: `${ORIGIN}/guestbook/#gesture-${WELCOME_ID}`,
        uptimeSec: Math.round(process.uptime()),
        backend: {
          pid: state.serverPid || null,
          port: state.port,
          ready: state.ready,
          restarts: state.restarts,
          readyForSec: state.ready ? Math.round((Date.now() - state.readyAt) / 1000) : 0,
          lastExit: state.lastExit,
        },
        checks,
        hint: hintFor(checks),
      };
      const body = JSON.stringify(payload, null, 2);
      res.writeHead(payload.ok ? 200 : 503, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
      res.end(body);
    }).catch((error) => {
      res.writeHead(500, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
      res.end(JSON.stringify({ service: SERVICE, ok: false, hint: `Health check itself failed: ${error?.stack || error}` }));
    });
  }
  if (!state.ready) return hold(req, res);
  forward(req, res);
});

// Vite's HMR socket and any other upgrade travel as raw bytes once the handshake is replayed.
server.on('upgrade', (req, socket, head) => {
  if (!state.ready) {
    socket.end('HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
    return;
  }
  const upstream = connect(state.port, HOST, () => {
    let handshake = `${req.method} ${req.url} HTTP/${req.httpVersion}\r\n`;
    for (let i = 0; i < req.rawHeaders.length; i += 2) handshake += `${req.rawHeaders[i]}: ${req.rawHeaders[i + 1]}\r\n`;
    upstream.write(handshake + '\r\n');
    if (head.length) upstream.write(head);
    socket.pipe(upstream);
    upstream.pipe(socket);
  });
  upstream.on('error', () => socket.destroy());
  socket.on('error', () => upstream.destroy());
  upstream.on('close', () => socket.destroy());
  socket.on('close', () => upstream.destroy());
});

// ---------------------------------------------------------------------------------------------
// Owning the port
// ---------------------------------------------------------------------------------------------
const slashesDown = (value) => String(value).replaceAll('/', '\\').toLowerCase();
const isBareDevServer = (command) => /astro[\\/]bin[\\/]astro\.mjs["']?\s+dev\b/i.test(command) && slashesDown(command).includes(slashesDown(REPO));

async function claimPort() {
  // An existing supervisor can identify itself without slow Windows process inspection.
  try {
    const health = await fetchHealth();
    if (health?.service === SERVICE && health.repo === REPO) {
      log(`already supervised by pid ${health.pid}, up ${health.uptimeSec} s`);
      return 'already';
    }
  } catch { /* A closed port or an unrelated service needs the ownership checks below. */ }
  let owner = await portOwner(PORT);
  if (!owner) return 'free';
  const command = commandLineOf(owner);
  if (isBareDevServer(command)) {
    log(`port ${PORT} is held by a bare dev server (pid ${owner}); taking over`);
    killTree(owner);
    for (let i = 0; i < 60 && (owner = await portOwner(PORT)); i++) await sleep(250);
    return owner ? 'foreign' : 'free';
  }
  try {
    const health = await fetchHealth(1000);
    if (health?.service === SERVICE && health.repo === REPO) {
      log(`already supervised by pid ${owner}, up ${health.uptimeSec} s`);
      return 'already';
    }
  } catch { /* not one of ours */ }
  log(`port ${PORT} is held by another program (pid ${owner}): ${command.slice(0, 160) || 'unknown'}`);
  return 'foreign';
}

function shutdown(signal) {
  if (state.stopping) return;
  state.stopping = true;
  clearTimeout(state.restartTimer);
  log(`supervisor stopping (${signal})`);
  killBackend('supervisor stop');
  server.close();
  setTimeout(() => process.exit(0), 1500).unref();
}

if (args.includes('--status')) {
  try {
    const health = await fetchHealth();
    console.log(JSON.stringify(health, null, 2));
    process.exit(health.ok ? 0 : 1);
  } catch (error) {
    console.log(JSON.stringify({
      service: SERVICE, ok: false, url: ORIGIN,
      hint: `Nothing answers on ${ORIGIN} (${error.message}). Start it with "npm run dev:stable -- --detach".`,
    }, null, 2));
    process.exit(1);
  }
}

if (args.includes('--detach')) {
  const child = spawn(process.execPath, [fileURLToPath(import.meta.url), ...args.filter((arg) => arg !== '--detach')], {
    cwd: REPO, detached: true, stdio: 'ignore', windowsHide: true,
  });
  child.unref();
  console.log(`dev-stable handed to background pid ${child.pid}; check with "npm run dev:stable -- --status"`);
  process.exit(0);
}

const claim = await claimPort();
if (claim === 'foreign') {
  log('refusing to start: the port belongs to another program');
  process.exit(1);
}
if (claim === 'already') process.exit(0);

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('uncaughtException', (error) => log(`UNCAUGHT ${error?.stack || error}`));
process.on('unhandledRejection', (error) => log(`UNHANDLED ${error?.stack || error}`));
server.on('error', (error) => { log(`front door failed: ${error.message}`); process.exit(1); });
server.listen(PORT, HOST, () => {
  log(`front door listening on ${ORIGIN} (repo ${REPO})`);
  launch();
});
setInterval(() => {
  if (state.ready) void runChecks().then(reportBroken);
}, 60000).unref();
