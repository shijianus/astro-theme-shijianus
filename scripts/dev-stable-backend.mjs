#!/usr/bin/env node
// Runs the real dev server on behalf of scripts/dev-stable.mjs and leaves together with it, so a
// supervisor that disappears never leaves an Astro process behind on a port nobody knows.
import { spawn, spawnSync } from 'node:child_process';

const [command, ...args] = process.argv.slice(2);
const windows = process.platform === 'win32';
const server = spawn(command, args, { stdio: 'inherit', windowsHide: true });
if (process.connected) process.send({ type: 'started', pid: server.pid });

const stop = (signal) => {
  if (windows) spawnSync('taskkill', ['/PID', String(server.pid), '/T', '/F'], { stdio: 'ignore' });
  else { try { process.kill(-server.pid, signal); } catch { server.kill(signal); } }
};
process.on('SIGINT', () => stop('SIGINT'));
process.on('SIGTERM', () => stop('SIGTERM'));

// A parent that is gone means nobody fronts this server any more.
const watch = setInterval(() => {
  try { process.kill(process.ppid, 0); } catch { clearInterval(watch); stop('SIGKILL'); process.exit(0); }
}, 2000);

server.on('error', (error) => { console.error(`dev-stable-backend: ${error.message}`); process.exit(1); });
server.on('exit', (code, signal) => {
  clearInterval(watch);
  process.exit(code ?? 1);
});
