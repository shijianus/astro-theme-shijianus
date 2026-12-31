import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { build } from 'esbuild';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// The local guestbook has to work wherever a developer lands, without anyone preparing data:
// `astro dev` without D1, a Worker without D1, a fresh local D1. This locks in the invariants that
// make that true, and the API contract the browser client rests on.
const root = fileURLToPath(new URL('../', import.meta.url));
const shared = pathToFileURL(join(root, 'functions/_lib/gesture-shared.ts')).href;
const stores = await import(shared);
const { openGuestbookStore } = await import('./guestbook-dev-store.mjs');
const { ensureDevGuestbook } = await import('../functions/_lib/guestbook-startup.ts');
const work = mkdtempSync(join(tmpdir(), 'guestbook-local-'));
const WELCOME = 'pinned_welcome_official';
const WELCOME_PATH = `/api/gestures?id=${WELCOME}&trackView=0`;
const checks = [];
const check = (value, message) => { assert.ok(value, message); checks.push(message); };

// Every start behaves like a fresh `astro dev` process launched inside `dir`.
async function start(dir) {
  process.chdir(dir);
  stores.memoryFallbackStore.clear();
  stores.memoryBoostsStore.clear();
  stores.memorySubscriptionsStore.clear();
  const disk = openGuestbookStore(dir);
  await ensureDevGuestbook({ IS_DEV: 'true' });
  return { ...stores, ...disk };
}
const room = (name) => mkdirSync(join(work, name)) || join(work, name);
const rows = (mod) => [...mod.memoryFallbackStore.values()];
const devReply = { id: 'dev_reply_1', post_slug: 'guestbook', parent_id: WELCOME, post_type: 'gesture', author_id: 'reader_1', author_name: '青禾', author_role: 'reader', message: '本地测试回复', likes_count: 0, status: 'published', created_at: '2026-12-26T10:00:00.000Z', updated_at: '2026-12-26T10:00:00.000Z' };

try {
  // -------------------------------------------------------------------------------------------
  // 1. Fallback stores
  // -------------------------------------------------------------------------------------------
  const fresh = room('fresh');
  let mod = await start(fresh);
  check(mod.memoryFallbackStore.get(WELCOME)?.status === 'pinned', 'fresh checkout serves the pinned welcome');
  check(rows(mod).filter((row) => row.parent_id === WELCOME).length === 4 && mod.memoryBoostsStore.size === 3, 'built-in floors and Boosts follow it');
  check(readdirSync(fresh).length === 0, 'starting writes nothing to disk');

  const snapshotted = room('saved');
  const savedWelcome = { ...mod.memoryFallbackStore.get(WELCOME), likes_count: 27, views_count: 123,
    reactions: JSON.stringify({ summary: { '❤️': 27 }, userProfiles: {} }) };
  writeFileSync(join(snapshotted, '.comments-dev.json'), JSON.stringify([savedWelcome]));
  mod = await start(snapshotted);
  const fromSnapshot = mod.memoryFallbackStore.get(WELCOME);
  check(fromSnapshot.likes_count === 27 && fromSnapshot.views_count === 123, 'saved counts replace the built-in counts');
  check(JSON.parse(fromSnapshot.reactions).summary['❤️'] === 27, 'saved reactions are kept');
  check(rows(mod).find((row) => row.id === 'reply_floor_5_official').quote_source, 'quoted floor keeps its quote');
  check(mod.memoryBoostsStore.get('boost_detail_sub_3').gesture_id === 'reply_floor_3_official', 'Boosts stay bound to their floor');

  const owned = room('owned');
  const edited = { ...fromSnapshot, message: '本地改写过的主帖', likes_count: 1 };
  writeFileSync(join(owned, '.comments-dev.json'), JSON.stringify([edited, devReply]));
  writeFileSync(join(owned, '.boosts-dev.json'), JSON.stringify([{ id: 'dev_boost_1', gesture_id: WELCOME, user_id: 'reader_1', author_name: '青禾', author_avatar: '', content: '本地短评', created_at: '2026-12-26T10:01:00.000Z' }]));
  mod = await start(owned);
  check(mod.memoryFallbackStore.size === 2 && mod.memoryBoostsStore.size === 1, 'nothing is added around developer data');
  check(mod.memoryFallbackStore.get(WELCOME).message === '本地改写过的主帖', 'an edited welcome is not replaced');

  const deleted = room('deleted');
  writeFileSync(join(deleted, '.comments-dev.json'), JSON.stringify([{ ...edited, status: 'deleted' }, devReply]));
  mod = await start(deleted);
  check(mod.memoryFallbackStore.get(WELCOME)?.status === 'deleted', 'a deliberate deletion stays deleted after a restart');
  check(mod.memoryFallbackStore.get('dev_reply_1')?.message === devReply.message, 'developer replies survive the restore');

  const broken = room('broken');
  const truncated = '[{"id":"pinned_welcome_official","message":"被截断的';
  writeFileSync(join(broken, '.comments-dev.json'), truncated);
  writeFileSync(join(broken, '.boosts-dev.json'), '{}');
  const originalWarn = console.warn;
  console.warn = () => {};
  try { mod = await start(broken); } finally { console.warn = originalWarn; }
  check(readFileSync(join(broken, '.comments-dev.json'), 'utf8') === truncated, 'starting leaves an unreadable store untouched');
  check(mod.memoryFallbackStore.get(WELCOME)?.status === 'pinned' && mod.memoryBoostsStore.size === 3, 'the thread is served after a broken load');
  mod.saveDevStore('comments');
  mod.saveDevStore('boosts');
  const corrupt = readdirSync(broken).find(name => name.startsWith('.comments-dev.json.') && name.endsWith('.corrupt'));
  check(corrupt && readFileSync(join(broken, corrupt), 'utf8') === truncated, 'the first successful save preserves corrupt bytes separately');
  check(readdirSync(broken).some(name => name.startsWith('.boosts-dev.json.') && name.endsWith('.corrupt')), 'non-array files are preserved on save too');

  const changed = room('changed');
  mod = await start(changed);
  mod.saveDevStore('comments');
  writeFileSync(join(changed, '.comments-dev.json'), 'externally changed');
  mod.memoryFallbackStore.get(WELCOME).message = 'must not replace external changes';
  assert.throws(() => mod.saveDevStore('comments'), /保存失败/);
  check(readFileSync(join(changed, '.comments-dev.json'), 'utf8') === 'externally changed', 'concurrent file edits are never overwritten');
  check(mod.memoryFallbackStore.get(WELCOME).message === stores.STARTER_PINNED_GESTURE_ROW.message, 'failed saves restore the last committed in-memory snapshot');

  const partial = room('partial');
  writeFileSync(join(partial, '.comments-dev.json'), JSON.stringify([devReply, { id: 7 }, 'x', null, { message: 'no id' }]));
  mod = await start(partial);
  check(rows(mod).every((row) => typeof row.id === 'string' && row.id !== '7'), 'rows without a usable id are skipped');
  check(mod.memoryFallbackStore.has('dev_reply_1') && mod.memoryFallbackStore.get(WELCOME)?.status === 'pinned', 'usable rows load and the gaps are filled');

  const workerStart = spawnSync(process.execPath, ['--input-type=module', '-e', `
    globalThis.process = undefined;
    const mod = await import(${JSON.stringify(shared)});
    console.log(JSON.stringify([...mod.memoryFallbackStore.values()].map((row) => row.id)));
  `], { cwd: fresh, encoding: 'utf8' });
  check(workerStart.status === 0 && workerStart.stdout.trim() === '[]', `a Worker with a database never seeds at start${workerStart.stderr ? `: ${workerStart.stderr.trim().split('\n').at(-1)}` : ''}`);

  // -------------------------------------------------------------------------------------------
  // 2. The gesture API as `astro dev` runs it: Node, no D1, nothing prepared
  // -------------------------------------------------------------------------------------------
  const api = room('api');
  process.chdir(api);
  stores.memoryFallbackStore.clear(); stores.memoryBoostsStore.clear(); stores.memorySubscriptionsStore.clear();
  const { onRequest } = await import(pathToFileURL(join(root, 'functions/api/gestures.ts')).href + '?api=1');
  const { memoryFallbackStore, memoryBoostsStore } = await import(`${shared}?api=1`);
  const call = (path, data, token = 'vst_local_invariant_visitor') => onRequest({
    request: new Request(`http://127.0.0.1${path}`, {
      method: data ? 'POST' : 'GET',
      headers: { 'content-type': 'application/json', ...(token ? { 'x-comment-session-token': token, authorization: `Bearer ${token}` } : {}) },
      ...(data ? { body: JSON.stringify(data) } : {}),
    }),
    env: { IS_DEV: 'true' },
  });
  const read = async () => { const response = await call(WELCOME_PATH); return { status: response.status, ...(await response.json()) }; };
  const wipe = () => { memoryFallbackStore.clear(); memoryBoostsStore.clear(); };

  let first = await read();
  check(first.status === 200 && first.ok && first.gesture.id === WELCOME && first.subGestures.length === 4, 'the very first read answers with the full thread');
  wipe();
  let healed = await read();
  check(healed.status === 200 && healed.ok && memoryFallbackStore.get(WELCOME)?.status === 'pinned', 'a read repairs a store that was wiped underneath it');
  memoryFallbackStore.get(WELCOME).status = 'deleted';
  check((await read()).status === 404, 'a thread the developer deleted on purpose stays deleted');
  // The instance the handler itself uses: its constants are the ones the store was filled from.
  const { STARTER_PINNED_GESTURE_ROW } = await import(shared);
  check(STARTER_PINNED_GESTURE_ROW.status === 'pinned', 'changing a stored row never reaches the built-in rows');
  wipe();
  const published = await call('/api/gestures', { action: 'reply', rootId: WELCOME, replyToId: WELCOME, message: '存储被清空之后仍然可以回复。' });
  const publishedBody = await published.json();
  check(published.status === 200 && publishedBody.ok, `a write after a wipe lands on a repaired store (got HTTP ${published.status} ${JSON.stringify(publishedBody).slice(0, 160)})`);
  const missing = await call('/api/gestures?id=not_there&trackView=0');
  check(missing.status === 404, 'an unknown thread is still a clean 404');

  // -------------------------------------------------------------------------------------------
  // 3. The same handler inside the Worker runtime, for each way a database can be bound
  // -------------------------------------------------------------------------------------------
  const bundled = await build({
    stdin: { resolveDir: root, contents: `
      import { onRequest } from './functions/api/gestures.ts';
      export default { fetch(request, env) { return onRequest({ request, env }); } };` },
    bundle: true, format: 'esm', write: false,
  });
  for (const [label, options, welcomeStatus] of [
    ['a Worker without a database', { bindings: { IS_DEV: 'true' } }, 200],
    ['a fresh local D1 in development', { d1Databases: ['DB'], bindings: { IS_DEV: 'true' } }, 200],
    ['a fresh D1 under production semantics', { d1Databases: ['DB'] }, 404],
  ]) {
    const worker = new Miniflare(convertV4MiniflareOptions({ modules: true, script: bundled.outputFiles[0].text, compatibilityDate: '2026-04-27', ...options }));
    try {
      const status = async (path) => (await worker.dispatchFetch('http://test.local' + path)).status;
      check(await status(WELCOME_PATH) === welcomeStatus && await status('/api/gestures?id=not_there&trackView=0') === 404, `${label} answers the welcome with ${welcomeStatus} and nothing else changes`);
    } finally { await worker.dispose(); }
  }

  // -------------------------------------------------------------------------------------------
  // 4. The browser client: what it accepts as a thread, and what it keeps waiting for
  // -------------------------------------------------------------------------------------------
  const client = (await build({ entryPoints: [join(root, 'src/lib/gesture-detail-client.ts')], bundle: true, format: 'esm', platform: 'node', write: false })).outputFiles[0].text;
  const { fetchGestureDetail } = await import(`data:text/javascript;base64,${Buffer.from(client).toString('base64')}`);
  const node = { postSlug: 'guestbook', postType: 'gesture', status: 'published', authorName: '读者',
    authorId: 'reader_1', createdAt: '2026-12-26T10:00:00Z', likesCount: 0 };
  const thread = { ok: true, gesture: { ...node, id: WELCOME, message: '主帖' },
    subGestures: [{ ...node, id: 'reply_1', parentId: WELCOME, message: '回复' }],
    boostsByGestureId: { [WELCOME]: [{ id: 'boost_1', gestureId: WELCOME, authorName: '读者', createdAt: node.createdAt, content: '短评' }] } };
  const answer = (status, type, body) => () => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers: { 'content-type': type } });
  const JSON_TYPE = 'application/json; charset=utf-8';
  const scripted = (script) => {
    const calls = [];
    globalThis.fetch = async (url) => { calls.push(String(url)); return script[calls.length - 1](); };
    return calls;
  };
  const realFetch = globalThis.fetch;
  try {
    let calls = scripted([() => { throw new TypeError('Failed to fetch'); }, answer(503, 'text/html', '<h1>Bad Gateway</h1>'), answer(200, JSON_TYPE, thread)]);
    let began = Date.now();
    let result = await fetchGestureDetail(WELCOME, true);
    check(result.ok && result.subGestures.length === 1 && calls.length === 3 && Date.now() - began >= 1400, 'a dropped request and a 503 are waited out, then the thread arrives');
    check(calls.map((url) => new URL(url, 'http://x').searchParams.get('trackView')).join() === '1,0,0', 'only the first attempt may count a view');

    calls = scripted([answer(404, JSON_TYPE, { ok: false, error: 'Gesture not found' })]);
    result = await fetchGestureDetail(WELCOME);
    check(calls.length === 1 && result.ok === false && result.error === '该讨论不存在或已被移除', 'a missing thread is final at once and worded for the reader');

    calls = scripted([answer(404, 'text/html', '<!doctype html><title>404</title>')]);
    result = await fetchGestureDetail(WELCOME);
    check(calls.length === 1 && result.error === 'HTTP 404', 'an HTML page standing where the API should be is reported, not retried');

    calls = scripted([answer(200, JSON_TYPE, { ok: true }), answer(200, JSON_TYPE, { ...thread, subGestures: [...thread.subGestures, { id: 'junk' }, null] })]);
    result = await fetchGestureDetail(WELCOME);
    check(calls.length === 2 && result.ok && result.subGestures.length === 1, 'a success without a thread is retried, and junk floors never reach the view');

    calls = scripted([answer(403, JSON_TYPE, { ok: false, error: 'forbidden' })]);
    result = await fetchGestureDetail(WELCOME);
    check(calls.length === 1 && result.error === 'forbidden', 'a refusal with a reason is passed on untouched');
  } finally { globalThis.fetch = realFetch; }

  // -------------------------------------------------------------------------------------------
  // 5. Every API the guestbook calls has to be served by the dev server as JSON
  // -------------------------------------------------------------------------------------------
  const clientFiles = ['src/components/theme/GuestbookBoard.tsx', 'src/components/theme/GuestbookIsland.tsx', 'src/lib/gesture-detail-client.ts', 'src/lib/gesture-client.ts', 'src/lib/comment-client.ts'];
  const prefixes = new Set();
  for (const file of readdirSync(join(root, 'src/components/theme/gesture-detail')).filter((name) => name.endsWith('.tsx'))) clientFiles.push(`src/components/theme/gesture-detail/${file}`);
  for (const file of clientFiles) {
    for (const match of readFileSync(join(root, file), 'utf8').matchAll(/[`'"]\/api\/([A-Za-z0-9_-]+)/g)) prefixes.add(`/api/${match[1]}`);
  }
  const devConfig = readFileSync(join(root, 'astro.config.mjs'), 'utf8');
  check([...prefixes].every((prefix) => devConfig.includes(`'${prefix}'`) || devConfig.includes(`\`${prefix}`) || devConfig.includes(`"${prefix}"`)), `every API the guestbook calls (${[...prefixes].sort().join(', ')}) has a dev middleware`);
  const stable = readFileSync(join(root, 'scripts/dev-stable.mjs'), 'utf8');
  check([...prefixes].every((prefix) => stable.includes(prefix)), 'the supervisor probes each of them for a JSON answer');

  console.log(`PASS ${checks.length} checks | fallback stores, Node dev API, Worker runtime, browser client, dev API contract`);
} finally {
  process.chdir(root);
  rmSync(work, { recursive: true, force: true });
}
