import { build } from 'esbuild';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';

// Only the two lab services for an existing local Astro/static site. Never serve the blog here.
const root = fileURLToPath(new URL('../', import.meta.url));
const read = name => readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');
const origins = (process.argv.length > 2 ? process.argv.slice(2) : ['http://127.0.0.1:60637']).map(value => {
  const site = new URL(value);
  if (site.protocol !== 'http:' || site.hostname !== '127.0.0.1' || !site.port) throw Error('Expected a loopback preview origin');
  return site.origin;
});
const output = await build({ stdin: { resolveDir: root, contents: `
  import { onRequest } from './functions/api/lab-works.ts';
  export default { fetch(request,env) {
    if (new URL(request.url).pathname !== '/api/lab-works' || !${JSON.stringify(origins)}.includes(request.headers.get('origin'))) return new Response(null, {status:403});
    return onRequest({request,env});
  } };` }, bundle: true, write: false, format: 'esm' });
const api = new Miniflare(convertV4MiniflareOptions({
  host: '127.0.0.1', port: 60647, modules: true, script: output.outputFiles[0].text,
  compatibilityDate: '2026-04-27', d1Databases: ['DB'], d1Persist: `${root}.wrangler/lab-studio`,
}));
const db = await api.getD1Database('DB');
await db.prepare(read('migrations/0001_runtime_core.sql').split(';')[0]).run();
for (const statement of read('migrations/0012_lab_works.sql').split(';').map(s => s.trim()).filter(Boolean)) await db.prepare(statement).run();
const bridge = new Map([['/', read('sandbox-runner/index.html')], ['/bridge.js', read('sandbox-runner/bridge.js')]]);
const headers = Object.fromEntries(read('sandbox-runner/_headers').split(/\r?\n/).filter(line => /^  [\w-]+: /.test(line)).map(line => {
  const index = line.indexOf(':');
  return [line.slice(0,index).trim(),line.slice(index+1).trim().replace(/frame-ancestors [^;]+;/, `frame-ancestors ${origins.join(' ')};`)];
}));
const receiver = createServer((req, res) => {
  const path = req.url.split('?')[0];
  if (req.headers.host !== 'localhost:60648' || req.method !== 'GET' || !bridge.has(path)) return res.writeHead(404).end();
  res.writeHead(200, { ...headers, 'Content-Type': (path === '/' ? 'text/html' : 'text/javascript') + '; charset=utf-8' });
  res.end(bridge.get(path));
});
receiver.listen(60648, '127.0.0.1', () => console.log('Local Lab only:', origins.join(', '), 'API', '127.0.0.1:60647', 'receiver', 'localhost:60648'));
async function stop() { receiver.close(); await api.dispose(); }
process.once('SIGINT', stop);
process.once('SIGTERM', stop);
