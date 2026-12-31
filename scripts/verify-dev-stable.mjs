import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { createServer as createNetServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// The supervisor is what makes http://127.0.0.1:4399 a stable address. These checks run it against
// a stand-in dev server that can be delayed, broken and killed on cue, so every promise the
// supervisor makes is observed rather than assumed.
const supervisorPath = fileURLToPath(new URL('./dev-stable.mjs', import.meta.url));
const work = mkdtempSync(join(tmpdir(), 'dev-stable-check-'));
const control = join(work, 'control');
mkdirSync(control);
const WINDOWS = process.platform === 'win32';
const HEALTHY_CHECKS = ['backend ready', 'guestbook page', 'official thread', 'board lists it', 'JSON route /api/upload-image', 'JSON route /api/auth/config'];
const checks = [];
const check = (value, message) => { assert.ok(value, message); checks.push(message); };
const setMode = (mode) => writeFileSync(join(control, 'mode.json'), JSON.stringify(mode));
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const until = async (probe, timeoutMs, label) => {
  const limit = Date.now() + timeoutMs;
  while (Date.now() < limit) {
    const found = await probe();
    if (found) return found;
    await sleep(150);
  }
  throw new Error(`timed out waiting for ${label}`);
};
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const killTree = (pid) => {
  if (WINDOWS) spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' });
  else { try { process.kill(pid, 'SIGKILL'); } catch { /* already gone */ } }
};
const freePort = () => new Promise((done, reject) => {
  const probe = createNetServer();
  probe.on('error', reject);
  probe.listen(0, '127.0.0.1', () => { const { port } = probe.address(); probe.close(() => done(port)); });
});

// A stand-in for `astro dev`: Vite's client script, the guestbook page, the guestbook APIs, a
// WebSocket echo and a slow stream. Its behaviour is read from the control file on every request.
const STUB = [
  "import { createServer } from 'node:http';",
  "import { createHash } from 'node:crypto';",
  "import { readFileSync } from 'node:fs';",
  "import { join } from 'node:path';",
  "const port = Number(process.argv[1]);",
  "const control = process.argv[2];",
  "const settings = () => { try { return JSON.parse(readFileSync(join(control, 'mode.json'), 'utf8')); } catch { return {}; } };",
  "if (settings().lockRefused) { console.error('Another astro dev server is already running.'); process.exit(1); }",
  "setTimeout(() => {",
  "  const server = createServer((req, res) => {",
  "    const mode = settings();",
  "    const path = req.url.split('?')[0];",
  "    const send = (status, type, body, headers = {}) => { res.writeHead(status, { 'content-type': type, ...headers }); res.end(body); };",
  "    if (path === '/@vite/client') return send(200, 'text/javascript', '// stand-in for the Vite client');",
  "    if (path === '/guestbook/') return send(200, 'text/html; charset=utf-8', '<!doctype html><div id=\"guestbook-dashboard\"></div><span id=\"backend-pid\">' + process.pid + '</span>');",
  "    if (path === '/__stub/echo') {",
  "      let body = '';",
  "      req.on('data', (chunk) => { body += chunk; });",
  "      return req.on('end', () => send(201, 'application/json', JSON.stringify({ method: req.method, body, host: req.headers.host, cookie: req.headers.cookie }), { 'set-cookie': ['a=1', 'b=2'] }));",
  "    }",
  "    if (path === '/__stub/stream') {",
  "      res.writeHead(200, { 'content-type': 'text/plain' });",
  "      return (async () => { for (const word of ['one', 'two', 'three']) { res.write(word + '\\n'); await new Promise((done) => setTimeout(done, 150)); } res.end(); })();",
  "    }",
  "    if (path === '/api/gestures') return mode.failWelcome ? send(404, 'application/json', '{\"ok\":false}') : send(200, 'application/json', '{\"ok\":true,\"gesture\":{\"id\":\"pinned_welcome_official\"},\"subGestures\":[]}');",
  "    if (path === '/api/comments') return mode.failBoard ? send(500, 'application/json', '{\"ok\":false}') : send(200, 'application/json', '{\"ok\":true,\"comments\":[{\"id\":\"pinned_welcome_official\"}]}');",
  "    if (path === '/api/upload-image') return send(405, 'application/json', '{\"ok\":false}');",
  "    if (path === '/api/auth/config') return send(200, 'application/json', '{\"ok\":true}');",
  "    if (path === '/api/html') return send(404, 'text/html', '<h1>not found</h1>');",
  "    send(404, 'text/plain', '');",
  "  });",
  "  server.on('upgrade', (req, socket) => {",
  "    const accept = createHash('sha1').update(req.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');",
  "    socket.write('HTTP/1.1 101 Switching Protocols\\r\\nUpgrade: websocket\\r\\nConnection: Upgrade\\r\\nSec-WebSocket-Accept: ' + accept + '\\r\\n\\r\\n');",
  "    socket.on('data', (frame) => {",
  "      if (frame.length < 2 || frame[0] !== 0x81) return;",
  "      const length = frame[1] & 0x7f;",
  "      const mask = frame.subarray(2, 6);",
  "      const payload = Buffer.from(frame.subarray(6, 6 + length).map((byte, index) => byte ^ mask[index % 4]));",
  "      socket.write(Buffer.concat([Buffer.from([0x81, payload.length]), payload]));",
  "    });",
  "  });",
  "  server.listen(port, '127.0.0.1');",
  "}, settings().delayReadyMs || 0);",
].join('\n');

const exchange = (port, path, { method = 'GET', headers = {}, body } = {}) => new Promise((done, reject) => {
  const req = request({ host: '127.0.0.1', port, path, method, headers }, (res) => {
    const chunks = [];
    const arrivals = [];
    res.on('data', (chunk) => { chunks.push(chunk); arrivals.push(Date.now()); });
    res.on('end', () => done({ status: res.statusCode, headers: res.headers, text: Buffer.concat(chunks).toString('utf8'), arrivals }));
  });
  req.on('error', reject);
  if (body) req.write(body);
  req.end();
});
const health = async (port) => JSON.parse((await exchange(port, '/__dev/health')).text);
const launch = (port) => {
  const child = spawn(process.execPath, [supervisorPath, '--port', String(port)], {
    env: {
      ...process.env,
      DEV_STABLE_BACKEND: JSON.stringify([process.execPath, '--input-type=module', '-e', STUB, '{port}', control]),
      DEV_STABLE_LOG_DIR: join(work, 'logs'),
      DEV_STABLE_LOCK_STOP: LOCK_STOP,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const run = { child, output: '' };
  child.stdout.on('data', (chunk) => { run.output += chunk; });
  child.stderr.on('data', (chunk) => { run.output += chunk; });
  run.exited = new Promise((done) => child.on('exit', (code) => done(code)));
  return run;
};
const statusCommand = (port) => spawnSync(process.execPath, [supervisorPath, '--port', String(port), '--status'], { encoding: 'utf8' });
// Stands in for `astro dev stop`, so the checks never touch a real dev server's lock.
const lockStopLog = join(work, 'lock-stop.log');
const LOCK_STOP = JSON.stringify([process.execPath, '-e', "require('node:fs').appendFileSync(process.argv[1], 'stop\\n')", lockStopLog]);
const websocketEcho = (port) => new Promise((done, reject) => {
  const socket = new WebSocket(`ws://127.0.0.1:${port}/hmr`);
  const timer = setTimeout(() => { socket.close(); reject(new Error('websocket echo timed out')); }, 8000);
  socket.addEventListener('error', () => { clearTimeout(timer); reject(new Error('websocket error')); });
  socket.addEventListener('open', () => socket.send('hello over the socket'));
  socket.addEventListener('message', (event) => { clearTimeout(timer); socket.close(); done(String(event.data)); });
});

const launched = [];
const cleanup = () => {
  for (const run of launched) killTree(run.child.pid);
  rmSync(work, { recursive: true, force: true });
};
// A check that waits forever proves nothing: the suite gives up loudly instead.
setTimeout(() => { console.error('verify-dev-stable timed out'); cleanup(); process.exit(2); }, 180000).unref();
try {
  // 1. While the backend is starting, the address holds instead of dying.
  setMode({ delayReadyMs: 5000 });
  const port = await freePort();
  const supervisor = launch(port);
  launched.push(supervisor);
  await until(async () => { try { return (await health(port)).service === 'astro-dev-stable'; } catch { return false; } }, 20000, 'the front door');
  const held = await exchange(port, '/guestbook/', { headers: { accept: 'text/html' } });
  check(held.status === 503 && held.text.includes('本地站点正在启动') && held.headers['retry-after'] === '3', 'a page navigation gets a self-reloading holding page instead of a dead connection');
  const heldApi = await exchange(port, '/api/gestures?id=pinned_welcome_official&trackView=0');
  check(heldApi.status === 503 && JSON.parse(heldApi.text).ok === false, 'an API call gets 503 JSON while the backend is starting');
  const starting = await health(port);
  check(starting.ok === false && starting.checks.some((item) => item.name === 'backend ready' && !item.ok) && starting.hint, 'health tells the truth while nothing is ready');

  // 2. Ready: the backend is proxied untouched.
  const ready = await until(async () => { const current = await health(port).catch(() => null); return current?.ok ? current : false; }, 30000, 'a healthy backend');
  check(ready.backend.ready && ready.backend.restarts === 0 && ready.backend.pid > 0, 'health turns green once the backend answers');
  check(JSON.stringify(ready.checks.map((item) => item.name)) === JSON.stringify(HEALTHY_CHECKS), 'health covers the page, the thread, the board and every JSON route');
  const page = await exchange(port, '/guestbook/', { headers: { accept: 'text/html' } });
  check(page.status === 200 && page.text.includes('id="guestbook-dashboard"') && page.text.includes(String(ready.backend.pid)), 'a ready backend is proxied untouched');
  const echo = await exchange(port, '/__stub/echo?x=1', { method: 'POST', headers: { 'content-type': 'text/plain', cookie: 'session=1' }, body: 'payload' });
  const echoed = JSON.parse(echo.text);
  check(echo.status === 201 && echoed.method === 'POST' && echoed.body === 'payload' && echoed.host === `127.0.0.1:${port}` && echoed.cookie === 'session=1', 'method, query, body, cookies and the public Host header travel through');
  check(echo.headers['set-cookie']?.length === 2, 'repeated response headers survive');
  const stream = await exchange(port, '/__stub/stream');
  const gaps = stream.arrivals.slice(1).filter((at, index) => at - stream.arrivals[index] >= 80).length;
  check(stream.text === 'one\ntwo\nthree\n' && gaps >= 2, 'a streamed response is not buffered');
  check(await websocketEcho(port) === 'hello over the socket', "a WebSocket upgrade, as Vite's HMR uses, passes through");
  const notFound = await exchange(port, '/api/html');
  check(notFound.status === 404 && notFound.text === '<h1>not found</h1>', "the backend's own answers are returned as they are");

  // 3. The status command.
  const statusGood = statusCommand(port);
  check(statusGood.status === 0 && JSON.parse(statusGood.stdout).ok === true, '--status reports a healthy supervisor with exit code 0');

  // 4. A broken invariant is named, never hidden.
  setMode({ failWelcome: true });
  const broken = await until(async () => { const current = await health(port).catch(() => null); return current && !current.ok ? current : false; }, 15000, 'a failing invariant');
  check(broken.checks.find((item) => item.name === 'official thread')?.ok === false && broken.hint.includes('verify-guestbook-local'), 'a broken data invariant is named together with the way to confirm it');
  check(statusCommand(port).status === 1, '--status exits non-zero while an invariant is broken');
  setMode({ failWelcome: false });
  await until(async () => (await health(port).catch(() => null))?.ok, 15000, 'recovery');
  check(supervisor.output.includes('self-check recovered'), 'recovery is logged');

  // 5. The backend dies: it is replaced, and meanwhile the address still holds.
  const firstPid = (await health(port)).backend.pid;
  process.kill(firstPid, 'SIGKILL');
  let holdingPages = 0;
  await until(async () => {
    const page = await exchange(port, '/guestbook/', { headers: { accept: 'text/html' } }).catch(() => null);
    if (page?.status === 503 && page.text.includes('本地站点正在启动')) holdingPages += 1;
    const current = await health(port).catch(() => null);
    return Boolean(current?.ok && current.backend.pid !== firstPid && page?.status === 200 && page.text.includes(String(current.backend.pid)));
  }, 30000, 'a restarted backend');
  const replaced = await health(port);
  check(replaced.backend.restarts === 1 && replaced.ok, 'a backend that exits is restarted by itself and health is green again');
  check(holdingPages >= 1, 'while the backend is being replaced, the address keeps showing the holding page');
  check(/backend restart 1 in 1000 ms/.test(supervisor.output), 'a first crash is waited out with the shortest backoff');

  // 6. Astro's dev lock: never taken from a server that was there first, always reclaimed for this address.
  setMode({ lockRefused: true });
  const latecomerPort = await freePort();
  const latecomer = launch(latecomerPort);
  launched.push(latecomer);
  const waiting = await until(async () => { const current = await health(latecomerPort).catch(() => null); return current?.hint?.includes('dev lock') ? current : false; }, 25000, 'a supervisor blocked by the lock');
  check(waiting.ok === false && !existsSync(lockStopLog), 'a server that held the lock first is left alone, and named');
  killTree(latecomer.child.pid);
  process.kill((await health(port)).backend.pid, 'SIGKILL');
  await until(() => existsSync(lockStopLog), 25000, 'the lock to be reclaimed');
  check(readFileSync(lockStopLog, 'utf8').includes('stop'), "a server that took the lock from this one is asked to leave through Astro's own command");
  setMode({});
  const back = await until(async () => { const current = await health(port).catch(() => null); return current?.ok ? current : false; }, 40000, 'the backend after the lock is released');
  check(back.backend.restarts >= 2 && back.ok, 'the stable address comes back once the lock is free');

  // 7. Running it twice is harmless.
  const duplicate = launch(port);
  launched.push(duplicate);
  const duplicateCode = await Promise.race([duplicate.exited, sleep(25000).then(() => 'timeout')]);
  check(duplicateCode === 0 && duplicate.output.includes('already supervised'), `a second supervisor notices the first and leaves (exit ${duplicateCode}; ${duplicate.output.slice(-250)})`);

  // 8. A port owned by another program is refused, never taken.
  const foreign = createNetServer();
  const foreignSockets = new Set();
  foreign.on('connection', (socket) => { foreignSockets.add(socket); socket.on('close', () => foreignSockets.delete(socket)); });
  await new Promise((done) => foreign.listen(0, '127.0.0.1', done));
  const foreignPort = foreign.address().port;
  const refused = launch(foreignPort);
  launched.push(refused);
  const refusedCode = await Promise.race([refused.exited, sleep(25000).then(() => 'timeout')]);
  check(refusedCode === 1 && refused.output.includes('another program'), `a port owned by another program is refused (exit ${refusedCode}; ${refused.output.slice(-250)})`);
  const nobody = statusCommand(foreignPort);
  check(nobody.status === 1 && JSON.parse(nobody.stdout).hint.includes('dev:stable -- --detach'), '--status explains how to start when nothing is listening');
  for (const socket of foreignSockets) socket.destroy();
  await new Promise((done) => foreign.close(done));

  // 9. A supervisor that disappears takes its backend with it.
  const lastPid = (await health(port)).backend.pid;
  process.kill(supervisor.child.pid, 'SIGKILL');
  await until(() => !alive(lastPid), 12000, 'the backend to leave with its supervisor');
  check(!alive(lastPid), 'a supervisor that disappears never leaves a backend behind');

  console.log(`PASS ${checks.length} checks | holding page, transparent proxy, WebSocket and streams, status command, broken invariant, crash and restart, dev lock, duplicate start, foreign port, no orphans`);
} finally {
  cleanup();
}
