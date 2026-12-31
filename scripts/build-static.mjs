// Run the same static build on Windows and Unix without shell-specific environment assignments.
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';

const root = fileURLToPath(new URL('../', import.meta.url));
const require = createRequire(import.meta.url);
const astroPackage = require.resolve('astro/package.json');
const astroBin = JSON.parse(readFileSync(astroPackage, 'utf8')).bin.astro;
const env = { ...process.env, BLOG_BUILD_TARGET: 'static', PUBLIC_STATIC_EXPORT: '1' };
for (const script of [
  'scripts/sync-lab-sandbox-env.mjs', 'scripts/sync-content-versions.mjs',
  'scripts/sync-broadcast.mjs', 'scripts/sync-post-i18n.mjs',
  'scripts/sync-console-metrics.mjs', 'scripts/sync-friends-moments.mjs',
]) {
  const result = spawnSync(process.execPath, [script], { cwd: root, env, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}
const result = spawnSync(process.execPath, [resolve(dirname(astroPackage), astroBin), 'build', ...process.argv.slice(2)], {
  cwd: root, env, stdio: 'inherit',
});
if (result.error) throw result.error;
process.exit(result.status ?? 1);
