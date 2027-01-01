import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';

const base = process.argv[2] || 'http://127.0.0.1:8788';
const url = new URL(base);
if (!['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) throw new Error('Only local verification is allowed');
const out = resolve(process.argv[3] || '../artifacts/wrangler-acceptance-20261231');
mkdirSync(out, { recursive: true });
const report = { at: new Date().toISOString(), base, checks: [], routes: [], externalServices: [
  'Stripe charge, Telegram delivery, external image upload and provider AI need separately configured credentials; successful provider delivery is not asserted.',
] };
const record = (name, detail = {}) => { report.checks.push({ name, ...detail }); console.log(`PASS ${name}`); };
async function api(path, expected = 200, body, headers = {}) {
  const response = await fetch(base + path, { method: body === undefined ? 'GET' : 'POST',
    headers: { ...(body === undefined ? {} : { 'content-type': 'application/json', origin: url.origin }), ...headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(30000) });
  const text = await response.text();
  assert.equal(response.status, expected, `${path}: ${response.status} ${text.slice(0, 200)}`);
  assert.match(response.headers.get('content-type') || '', /application\/json/);
  const json = JSON.parse(text);
  record(`${body === undefined ? 'GET' : 'POST'} ${path}`, { status: response.status });
  return json;
}
try {
  const welcomeId = 'pinned_welcome_official';
  const thread = await api(`/api/gestures?id=${welcomeId}&trackView=0`);
  assert.equal(thread.gesture.id, welcomeId);
  assert.equal(thread.subGestures.length, 4);
  const board = await api('/api/comments?slug=guestbook&sort=new');
  assert(board.comments.some(row => row.id === welcomeId));
  await api('/api/gestures?id=missing_acceptance_thread&trackView=0', 404);
  const auth = await api('/api/auth/config');
  assert.equal(auth.ok, true);
  await api('/api/upload-image', 405);
  await api('/api/upload-image', 400, {});
  const upload = new FormData();
  upload.append('file', new Blob([readFileSync(new URL('../public/favicon.png', import.meta.url))], { type: 'image/png' }), 'acceptance.png');
  const uploadResponse = await fetch(base + '/api/upload-image', { method: 'POST', body: upload,
    headers: { origin: url.origin }, signal: AbortSignal.timeout(30000) });
  assert.equal(uploadResponse.status, 503, 'Unconfigured image host must not report a successful upload');
  const uploadBody = await uploadResponse.json();
  assert.equal(uploadBody.ok, false);
  assert.equal(uploadBody.url, undefined, 'No invented image URL may be returned');
  record('Valid image upload honestly reports the unconfigured host', { status: uploadResponse.status });
  await api('/api/ai-summary', 405);
  await api('/api/ai-summary', 400, {});
  const summary = await api('/api/ai-summary', 503, { slug: 'local-acceptance', title: 'Local acceptance',
    content: 'This local article is used to verify the unavailable provider response without inventing an AI answer.' });
  assert.equal(summary.ok, false);
  assert.equal(summary.summary, undefined);
  record('Unconfigured AI returns an explicit unavailable response');
  await api('/api/forms/submit', 405);
  await api('/api/forms/submit', 400, {});
  const form = await api('/api/forms/submit', 200, { formId: 'local-acceptance', title: 'Wrangler acceptance', fields: { message: 'Local D1 persistence check' } });
  assert.equal(form.persisted, true);
  assert.equal(form.notified, false);
  record('Form reports real D1 persistence and unavailable notification honestly');
  const token = `vst_acceptance_${Date.now()}`;
  const identity = { 'x-comment-session-token': token, authorization: `Bearer ${token}` };
  const comment = await api('/api/comments', 200, { action: 'create', slug: 'local-acceptance',
    message: 'Wrangler local database write and read verification.', authorName: 'Local reader', sessionToken: token }, identity);
  const id = comment.comment?.id;
  assert.equal(typeof id, 'string', JSON.stringify(comment));
  const list = await api('/api/comments?slug=local-acceptance', 200, undefined, identity);
  assert(list.comments.some(row => row.id === id));
  record('Published comment can be read back from D1', { id });
  const gallery = await api('/api/lab-works');
  assert(Array.isArray(gallery.works));
  const title = `Local scene ${Date.now()}`;
  const saved = await api('/api/lab-works', 201, { kind: 'scene', title, author: 'Local reader', description: 'Local D1 acceptance scene',
    payload: { shape: 'wave', color: '#aabbcc', amplitude: 0.8, frequency: 1.5 } });
  assert(saved.work?.id);
  const loaded = await api(`/api/lab-works?id=${saved.work.id}`);
  assert.equal(loaded.work.title, title);
  assert.equal(loaded.work.payload.amplitude, 0.8);
  const listing = await api('/api/lab-works');
  assert(listing.works.some(work => work.id === saved.work.id));
  record('Lab scene survives independent write, detail and list requests', { id: saved.work.id });
  await api('/api/lab-works', 403, { kind: 'scene', title, author: 'Local reader', description: '',
    payload: { shape: 'wave', color: '#aabbcc', amplitude: 0.8, frequency: 1.5 } }, { origin: 'https://untrusted.example' });
  await api('/api/create-payment-intent', 500, { amount: 1, currency: 'usd' });
  const methods = await fetch(base + '/api/lab-works', { method: 'OPTIONS', headers: { origin: url.origin } });
  assert.equal(methods.status, 204);
  assert.equal(methods.headers.get('access-control-allow-origin'), url.origin);
  record('Lab CORS preflight and cross-origin rejection');
  const site = resolve('dist');
  const routes = [];
  function scan(dir) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const file = join(dir, entry.name);
      if (entry.isDirectory()) scan(file);
      else if (entry.name.endsWith('.html')) {
        const route = '/' + file.slice(site.length + 1).split(sep).map(encodeURIComponent).join('/');
        routes.push(route.replace(/index\.html$/, ''));
      }
    }
  }
  scan(site);
  let index = 0;
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (index < routes.length) {
      const route = routes[index++];
      const response = await fetch(base + route, { signal: AbortSignal.timeout(30000) });
      const text = await response.text();
      assert.equal(response.status, 200, `${route}: ${response.status}`);
      assert(text.length > 0, `${route}: empty page`);
      assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
      assert(response.headers.get('content-security-policy')?.includes("default-src 'self'"), `${route}: missing CSP`);
      report.routes.push({ route, status: response.status, bytes: Buffer.byteLength(text) });
    }
  }));
  const missing = await fetch(base + '/missing-local-acceptance-page/');
  assert.equal(missing.status, 404);
  record('Every exported HTML route served by real Pages Functions with security headers', { count: report.routes.length });
  report.passed = true;
} catch (error) {
  report.passed = false; report.error = error.stack;
  throw error;
} finally {
  writeFileSync(join(out, 'pages-local.json'), JSON.stringify(report, null, 2));
}
