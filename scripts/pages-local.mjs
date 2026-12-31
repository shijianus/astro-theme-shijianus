// Isolated Cloudflare Pages runtime: no production bindings or project .dev.vars are loaded.
import { spawn, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const args = process.argv.slice(2);
const value = (flag, fallback) => args.includes(flag) ? args[args.indexOf(flag) + 1] : fallback;
const port = Number(value('--port', '8788'));
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('Invalid local port');
const project = resolve(root, '../artifacts/wrangler-local-project');
const state = resolve(root, value('--persist-to', '.wrangler/local-pages-state'));
const wrangler = resolve(root, 'node_modules/wrangler/bin/wrangler.js');
if (!existsSync(resolve(root, 'dist/index.html'))) throw new Error('Run npm run build:static first.');
mkdirSync(project, { recursive: true });
// Use a separate project root: Pages can rediscover config from generated worker paths.
// A Functions junction back into the repository would reload its production AI binding.
writeFileSync(resolve(project, 'package.json'), JSON.stringify({ name: 'shijianus-local-pages', private: true, type: 'module' }));
cpSync(resolve(root, 'functions'), resolve(project, 'functions'), { recursive: true });
for (const [name, target] of [['src', 'src'], ['public', 'public'], ['node_modules', 'node_modules'], ['assets', 'dist']]) {
  const link = resolve(project, name);
  if (!existsSync(link)) symlinkSync(resolve(root, target), link, process.platform === 'win32' ? 'junction' : 'dir');
  if (realpathSync(link) !== realpathSync(resolve(root, target))) throw new Error(`Unexpected local ${name} directory`);
}
writeFileSync(resolve(project, 'wrangler.jsonc'), JSON.stringify({
  name: 'shijianus-local-verification', compatibility_date: '2026-04-27',
  pages_build_output_dir: 'assets',
  vars: { IS_DEV: 'true' },
  d1_databases: [{ binding: 'DB', database_name: 'shijianus-local-verification',
    database_id: '00000000-0000-4000-8000-000000000001', migrations_dir: resolve(root, 'migrations') }],
}, null, 2));
writeFileSync(resolve(project, '.env.local-preview'), '# Local verification deliberately has no provider credentials.\n');
const env = { ...process.env, WRANGLER_SEND_METRICS: 'false', CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV: 'false' };
const common = { cwd: project, env, stdio: 'inherit' };
const migrate = spawnSync(process.execPath, [wrangler, 'd1', 'migrations', 'apply', 'DB', '--local', '--persist-to', state], {
  ...common, input: 'y\n', stdio: ['pipe', 'inherit', 'inherit'],
});
if (migrate.error) throw migrate.error;
if (migrate.status !== 0) process.exit(migrate.status ?? 1);
if (args.includes('--migrate-only')) process.exit(0);
console.log(`Local Pages: http://127.0.0.1:${port} | D1: ${state} | inspector: ${port + 1000}`);
const child = spawn(process.execPath, [wrangler, 'pages', 'dev', '--ip', '127.0.0.1', '--port', String(port),
  '--inspector-port', String(port + 1000 > 65535 ? 0 : port + 1000), '--persist-to', state,
  '--env-file', resolve(project, '.env.local-preview'), '--no-show-interactive-dev-session'], common);
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal));
child.on('error', error => { console.error(error.message); process.exitCode = 1; });
child.on('exit', code => { process.exitCode = code ?? 1; });
