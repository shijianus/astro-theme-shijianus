import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { build } from 'esbuild';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const sql = readFileSync(new URL('../migrations/0012_lab_works.sql', import.meta.url), 'utf8');
const bundle = await build({
  stdin: {
    resolveDir: root,
    contents: `
      import { onRequest } from './functions/api/lab-works.ts';
      export default { fetch(request, env) { return onRequest({request, env}); } };
    `,
  },
  bundle: true,
  format: 'esm',
  write: false,
});

async function makeWorker(withD1 = true, withLimiter = true) {
  const worker = new Miniflare(convertV4MiniflareOptions({
    modules: true,
    script: bundle.outputFiles[0].text,
    compatibilityDate: '2026-04-27',
    ...(withD1 ? { d1Databases: ['DB'] } : {}),
  }));
  if (withD1) {
    const db = await worker.getD1Database('DB');
    if (withLimiter) {
      await db.prepare(`CREATE TABLE rate_limits (
        namespace TEXT NOT NULL, bucket TEXT NOT NULL, actor_hash TEXT NOT NULL,
        count INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL,
        PRIMARY KEY (namespace, bucket, actor_hash)
      )`).run();
    }
    for (const statement of sql.split(/;\s*(?:\r?\n|$)/).map(value => value.trim()).filter(Boolean)) {
      await db.prepare(statement).run();
    }
  }
  return worker;
}

let checks = 0;
let ip = 1;
function nextIp() { return `198.51.100.${ip++}`; }
async function call(worker, path, { method = 'GET', body, headers = {}, address = nextIp(), expected = 200, requestOrigin = 'https://test.local' } = {}) {
  const response = await worker.dispatchFetch(`${requestOrigin}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(address ? { 'cf-connecting-ip': address } : {}),
      'user-agent': 'lab-works-local-test',
      ...headers,
    },
    ...(body !== undefined ? { body: typeof body === 'string' ? body : JSON.stringify(body) } : {}),
  });
  const text = await response.text();
  let result = null;
  if (text) {
    try { result = JSON.parse(text); } catch { assert.fail(`Expected JSON ${response.status}: ${text.slice(0, 150)}`); }
  }
  assert.equal(response.status, expected, `${method} ${path}: ${JSON.stringify(result)}`);
  if (expected !== 204) assert.match(response.headers.get('content-type') ?? '', /application\/json/);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  checks++;
  return { response, result };
}

const worker = await makeWorker();
try {
  const empty = await call(worker, '/api/lab-works');
  assert.deepEqual(empty.result, { works: [] });

  const sceneInput = {
    kind: 'scene', title: 'Local scene', author: 'Lab guest', description: 'Memory D1 test',
    payload: { shape: 'wave', color: '#ABCDEF', amplitude: 0.8, frequency: 1.5 },
  };
  const created = await call(worker, '/api/lab-works', { method: 'POST', body: sceneInput, expected: 201 });
  assert.deepEqual(Object.keys(created.result).sort(), ['work']);
  assert.deepEqual(Object.keys(created.result.work).sort(), ['author', 'createdAt', 'description', 'id', 'kind', 'title']);
  assert.match(created.result.work.id, /^[\da-f-]{36}$/);
  assert.equal(created.result.work.author, sceneInput.author);
  assert.equal(created.result.work.createdAt, new Date(created.result.work.createdAt).toISOString());
  const id = created.result.work.id;
  const detail = await call(worker, `/api/lab-works?id=${id}`);
  assert.deepEqual(detail.result.work, { ...created.result.work, payload: { ...sceneInput.payload, color: '#abcdef' } });
  const listed = await call(worker, '/api/lab-works');
  assert.deepEqual(listed.result.works, [created.result.work]);
  assert.ok(!JSON.stringify(listed.result).includes('payload'));

  await call(worker, '/api/lab-works?id=bad-id', { expected: 400 });
  await call(worker, '/api/lab-works?id=350deed5-2dec-41d5-ad68-2e250aad5a30', { expected: 404 });
  await call(worker, '/api/lab-works?id=bad&id=bad', { expected: 400 });
  await call(worker, '/api/lab-works', { method: 'PUT', expected: 405 });
  await call(worker, '/api/lab-works', {
    method: 'POST', headers: { 'content-type': 'text/plain' }, body: '{}', expected: 415,
  });
  await call(worker, '/api/lab-works', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: '{', expected: 400,
  });
  await call(worker, '/api/lab-works', {
    method: 'POST', body: { ...sceneInput, payload: { ...sceneInput.payload, amplitude: 200 } }, expected: 400,
  });
  await call(worker, '/api/lab-works', {
    method: 'POST', body: { ...sceneInput, unknown: true }, expected: 400,
  });
  await call(worker, '/api/lab-works', {
    method: 'POST', body: { ...sceneInput, author: 'ADMIN' }, expected: 403,
  });
  await call(worker, '/api/lab-works', {
    method: 'POST', body: { ...sceneInput, author: 'shijianus fan' }, expected: 403,
  });

  const glb = readFileSync(new URL('../public/lab/studio/rover.glb', import.meta.url));
  assert.ok(glb.byteLength <= 1024 * 1024, 'Bundled GLB stays inside the existing validator limit');
  const model = await call(worker, '/api/lab-works', {
    method: 'POST',
    body: { kind: 'model', title: 'Local GLB', author: 'Model maker', description: '', payload: glb.toString('base64') },
    expected: 201,
  });
  const fetchedModel = await call(worker, `/api/lab-works?id=${model.result.work.id}`);
  assert.equal(fetchedModel.result.work.payload, glb.toString('base64'));
  assert.ok(!JSON.stringify(listed.result).includes(glb.toString('base64')));
  checks++;

  const bundle = await call(worker, '/api/lab-works', {
    method: 'POST',
    body: {
      kind: 'bundle', title: 'Local source bundle', author: 'Bundle maker', description: 'Validated static files',
      payload: {
        version: 'lab-bundle-v2', schemaVersion: 'lab-bundle-v2', slug: 'community-test',
        title: 'Safe community bundle', description: 'Imported static sources', category: 'visual',
        language: 'html-css-js', exportedAt: '2026-12-14T00:00:00.000Z',
        files: [{ name: 'index.html', language: 'html', content: '<main>Static preview</main>' }],
        sourceKind: 'community',
      },
    },
    expected: 201,
  });
  const fetchedBundle = await call(worker, `/api/lab-works?id=${bundle.result.work.id}`);
  assert.equal(fetchedBundle.result.work.kind, 'bundle');
  assert.equal(fetchedBundle.result.work.payload.sourceKind, 'community');
  assert.equal(fetchedBundle.result.work.payload.files[0].content, '<main>Static preview</main>');
  checks++;

  await call(worker, '/api/lab-works', {
    address: '',
    headers: { 'x-forwarded-for': '203.0.113.77', 'x-real-ip': '203.0.113.88', 'x-shijianus-device-id': 'forged-network-identifier' },
  });
  const oversizedStream = new ReadableStream({
    start(controller) {
      const chunk = new Uint8Array(512 * 1024).fill(32);
      controller.enqueue(chunk);
      controller.enqueue(chunk);
      controller.enqueue(chunk);
      controller.enqueue(new Uint8Array(1));
      controller.close();
    },
  });
  const tooLarge = await worker.dispatchFetch('https://test.local/api/lab-works', {
    method: 'POST', headers: { 'cf-connecting-ip': nextIp(), 'content-type': 'application/json', 'user-agent': 'test' },
    body: oversizedStream, duplex: 'half',
  });
  assert.equal(tooLarge.status, 413);
  checks++;

  await call(worker, '/api/lab-works', {
    method: 'GET', address: '198.51.100.249', headers: { origin: 'https://attacker.example' }, expected: 403,
  });
  const cors = await call(worker, '/api/lab-works', {
    method: 'OPTIONS', address: '198.51.100.248', requestOrigin: 'http://127.0.0.1:8788',
    headers: { origin: 'http://127.0.0.1:8787' }, expected: 204,
  });
  assert.equal(cors.response.headers.get('access-control-allow-origin'), 'http://127.0.0.1:8787');
  assert.match(cors.response.headers.get('access-control-allow-methods') ?? '', /POST/);
  checks += 2;

  for (let i = 0; i < 6; i++) {
    await call(worker, '/api/lab-works', { method: 'POST', body: sceneInput, address: '198.51.100.245', expected: 201 });
  }
  const limited = await call(worker, '/api/lab-works', {
    method: 'POST', body: sceneInput, address: '198.51.100.245', expected: 429,
  });
  assert.ok(Number(limited.response.headers.get('retry-after')) > 0);
  checks++;

  for (let i = 0; i < 60; i++) {
    await call(worker, '/api/lab-works', { address: '198.51.100.244' });
  }
  const readLimited = await call(worker, '/api/lab-works', { address: '198.51.100.244', expected: 429 });
  assert.ok(Number(readLimited.response.headers.get('retry-after')) > 0);
  checks++;

  const db = await worker.getD1Database('DB');
  const limitRows = await db.prepare('SELECT actor_hash FROM rate_limits').all();
  assert.ok(limitRows.results.length > 0);
  assert.ok(limitRows.results.every(row => /^[a-f0-9]{64}$/.test(row.actor_hash)));
  assert.ok(!JSON.stringify(limitRows.results).includes('198.51.100.'));
  assert.ok(!JSON.stringify(limitRows.results).includes('203.0.113.77'));
  assert.ok(!JSON.stringify(limitRows.results).includes('203.0.113.88'));
  assert.ok(!JSON.stringify(limitRows.results).includes('forged-network-identifier'));
  const row = await db.prepare('SELECT payload_json FROM lab_works WHERE id = ?').bind(id).first();
  assert.equal(row.payload_json.includes('"shape":"wave"'), true);
  checks += 4;
  console.log(`PASS D1: ${checks} requests/checks; migration, scene/model/bundle persistence, contract, validation, size, CORS, privacy and rate limits`);
} finally {
  await worker.dispose();
}

const unavailableWorker = await makeWorker(false);
try {
  await call(unavailableWorker, '/api/lab-works', { expected: 503 });
  await call(unavailableWorker, '/api/lab-works', { method: 'POST', body: {
    kind: 'scene', title: 'Not saved', author: 'Lab guest', description: '',
    payload: { shape: 'wave', color: '#abcdef', amplitude: 0.8, frequency: 1.5 },
  }, expected: 503 });
  console.log('PASS unavailable D1: GET and POST return explicit 503; no fake empty gallery or success');
} finally {
  await unavailableWorker.dispose();
}

const brokenLimiterWorker = await makeWorker(true, false);
try {
  await call(brokenLimiterWorker, '/api/lab-works', { expected: 503 });
  console.log('PASS unavailable limiter: missing rate_limits returns explicit 503 rather than fail-open publishing');
} finally {
  await brokenLimiterWorker.dispose();
}
