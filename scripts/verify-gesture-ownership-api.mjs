import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { fileURLToPath } from 'node:url';

// Exercise the production handlers and auth service in the same local Worker/D1 runtime as guestbook-test-server.
const root = fileURLToPath(new URL('../', import.meta.url));
const bundled = await build({
  stdin: {
    resolveDir: root,
    contents: `
      import { onRequest as comments } from './functions/api/comments.ts';
      import { onRequest as gestures } from './functions/api/gestures.ts';
      import { createSessionForUser } from './functions/_lib/auth-service.ts';
      import { memoryFallbackStore } from './functions/_lib/gesture-shared.ts';
      export default { async fetch(request, env) {
        const path = new URL(request.url).pathname;
        if (path === '/__test__/session') return Response.json(await createSessionForUser(await request.json(), env));
        if (path === '/__test__/seed') {
          const row = await request.json();
          if (env.DB) {
            const keys = Object.keys(row);
            await env.DB.prepare('INSERT INTO comments (' + keys.join(',') + ') VALUES (' + keys.map(() => '?').join(',') + ')').bind(...Object.values(row)).run();
          } else memoryFallbackStore.set(row.id, row);
          return Response.json({ok:true});
        }
        return (path === '/api/gestures' ? gestures : comments)({ request, env });
      }};
    `,
  },
  bundle: true, format: 'esm', write: false,
});

for (const storage of ['D1', 'memory']) {
  const adminToken = 'local-gesture-api-test-admin-token';
  const worker = new Miniflare(convertV4MiniflareOptions({
    modules: true, script: bundled.outputFiles[0].text, compatibilityDate: '2026-04-27',
    ...(storage === 'D1' ? { d1Databases: ['DB'] } : {}),
    bindings: { IS_DEV: 'true', ADMIN_TOKEN: adminToken },
  }));
  const responses = {};
  let checks = 0;
  try {
    const call = async (path, data, token = '', status = 200, headers = {}) => {
      const response = await worker.dispatchFetch('http://test.local' + path, {
        method: data ? 'POST' : 'GET',
        headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token, 'x-comment-session-token': token } : {}), ...headers },
        ...(data ? { body: JSON.stringify(data) } : {}),
      });
      const result = await response.json();
      assert.equal(response.status, status, `${storage} ${path.split('?')[0]} ${data?.action || 'GET'}: ${result.error || response.status}`);
      assert.equal(result.ok ?? true, status < 400);
      responses[status] = (responses[status] || 0) + 1;
      checks++;
      return result;
    };
    const session = async (id, role = 'reader') => (await call('/__test__/session', {
      id, name: id, email: `${id}@local.test`, avatar: `/avatars/${id}.png`, website: '', role, provider: 'epomail',
    })).token;
    const alice = await session('alice');
    const aliceAgain = await session('alice');
    const bob = await session('bob');
    const admin = await session('site-owner-account', 'admin');
    const visitor = 'vst_ownership_test_visitor';
    const otherVisitor = 'vst_ownership_other_visitor';
    const create = (token, extra = {}) => call('/api/comments', {
      action: 'create', slug: 'guestbook', postType: 'gesture', message: 'Local ownership test discussion content.', ...extra,
    }, token);
    const detail = (id, token = '') => call('/api/gestures?id=' + id + '&trackView=0', null, token);
    const publish = (rootId, replyToId, token, extra = {}, status = 200) => call('/api/gestures', {
      action: 'publish', rootId, replyToId, message: '好', ...extra,
    }, token, status);
    const reply = (rootId, replyToId, token, extra = {}, status = 200) => publish(rootId, replyToId, token, { action: 'reply', ...extra }, status);
    const boost = (gestureId, token, content = '好', status = 200) => call('/api/gestures', { action: 'boost', gestureId, content }, token, status);
    const subscribe = (gestureId, token, status = 200) => call('/api/gestures', { action: 'subscribe', gestureId }, token, status);
    const legacy = (token, extra, status = 200) => call('/api/comments', { action: 'create', slug: 'guestbook', message: '好', ...extra }, token, status);
    const feed = token => call('/api/comments?slug=guestbook', null, token);
    const rootA = (await create(alice)).comment;
    const rootB = (await create(bob)).comment;
    const rootVisitor = (await create(visitor)).comment;
    const rootAdmin = (await create(admin)).comment;
    assert.equal(rootA.isOwn, true);
    assert.equal((await detail(rootA.id, aliceAgain)).gesture.isOwn, true);
    assert.equal((await detail(rootA.id, bob)).gesture.isOwn, false);
    assert.equal((await detail(rootA.id, rootA.authorId)).gesture.isOwn, false, 'raw author ID is not authentication');
    const managed = (await detail(rootA.id, admin)).gesture;
    assert.equal(managed.canManage, true);
    assert.equal(managed.isOwn, false);
    assert.equal((await detail(rootAdmin.id, admin)).gesture.isOwn, true);
    assert.equal((await detail(rootAdmin.id, adminToken)).gesture.isOwn, true);
    assert.equal((await call('/api/gestures?id=' + rootAdmin.id + '&trackView=0&session_token=' + admin)).gesture.isOwn, true);
    assert.equal((await detail(rootVisitor.id, visitor)).gesture.isOwn, true);
    assert.equal((await detail(rootVisitor.id, otherVisitor)).gesture.isOwn, false);
    for (const [token, ownId] of [[aliceAgain, rootA.id], [visitor, rootVisitor.id], [admin, rootAdmin.id]]) {
      const feed = await call('/api/comments?slug=guestbook', null, token);
      assert.equal(feed.comments.find(row => row.id === ownId).isOwn, true);
      assert.equal(feed.comments.find(row => row.id === rootB.id).isOwn, false);
      assert.ok(feed.comments.every(row => typeof row.isOwn === 'boolean' && !('session_token' in row) && !('sessionToken' in row)));
    }

    for (const [node, token] of [[rootA, aliceAgain], [rootVisitor, visitor], [rootAdmin, admin], [rootAdmin, adminToken]]) {
      for (const action of ['reply', 'publish', 'boost', 'react', 'subscribe']) {
        await call('/api/gestures', { action, rootId: node.id, id: node.id, gestureId: node.id, message: 'Own reply is forbidden', content: '短评', authorId: 'forged-other-user', sessionToken: 'forged-session' }, token, 403);
      }
      await call('/api/comments', { action: 'create', slug: 'guestbook', parentId: node.id, message: 'Legacy own reply is forbidden' }, token, 403);
      await call('/api/comments', { action: 'create', slug: 'guestbook', replyToId: node.id, postType: 'boost', message: '短评' }, token, 403);
      for (const action of ['like', 'reaction']) await call('/api/comments', { action, id: node.id, authorId: 'forged-other-user', sessionToken: 'forged-session' }, token, 403);
    }
    await call('/api/comments', { action: 'create', slug: 'unrelated-article', parentId: rootA.id, message: 'Cross-slug bypass' }, alice, 400);
    await call('/api/comments', { action: 'create', slug: 'guestbook', rootId: rootA.id, message: 'Root-ID-only bypass' }, alice, 403);
    await publish(rootA.id, rootA.id, alice, { quoteId: rootA.id, message: 'Own quotation' }, 403);
    await call('/api/gestures', { action: 'reply', rootId: rootA.id, message: 'Body-only account session', sessionToken: aliceAgain }, '', 403);
    await call('/api/gestures', { action: 'reply', rootId: rootAdmin.id, message: 'Body-only site-owner session', sessionToken: admin }, '', 403);
    await call('/api/comments', { action: 'create', slug: 'guestbook', parentId: rootVisitor.id, message: 'Body-only visitor session', sessionToken: visitor }, '', 403);
    for (const [path, data] of [
      ['/api/gestures', { action: 'reply', rootId: rootA.id, message: '好' }],
      ['/api/gestures', { action: 'boost', gestureId: rootA.id, content: '好' }],
      ['/api/gestures', { action: 'subscribe', gestureId: rootA.id }],
      ['/api/comments', { action: 'reaction', id: rootA.id }],
      ['/api/comments', { action: 'create', slug: 'guestbook', parentId: rootA.id, message: '好' }],
    ]) await call(path, data, aliceAgain, 403, { 'x-comment-session-token': visitor });
    assert.equal((await detail(rootA.id, alice)).subscribed, false);
    assert.equal((await detail(rootA.id, alice)).gesture.likesCount, 0);
    assert.equal((await subscribe(rootA.id, bob)).subscribed, true);
    assert.equal((await detail(rootA.id, bob)).subscribed, true);
    assert.equal((await subscribe(rootA.id, bob)).subscribed, false);
    assert.equal((await detail(rootA.id, bob)).subscribed, false);
    await subscribe('missing-gesture', bob, 404);
    const shortReply = (await reply(rootA.id, rootA.id, bob, { publishMode: 'boost' })).subGesture;
    assert.equal(shortReply.postType, 'gesture');
    assert.equal(shortReply.replyToId, rootA.id);
    assert.equal(shortReply.replyToBoost, null);
    assert.equal((await publish(rootA.id, rootA.id, bob, { publishMode: 'gesture' })).subGesture.message, '好');
    assert.equal((await publish(rootA.id, rootA.id, bob, { postType: 'gesture' })).subGesture.postType, 'gesture');
    assert.equal((await publish(rootA.id, rootA.id, bob, { publishMode: 'boost' })).boost.gestureId, rootA.id);
    const legacyShort = (await legacy(bob, { parentId: rootA.id, postType: 'gesture' })).comment;
    assert.equal(legacyShort.postType, 'gesture');
    assert.equal(legacyShort.replyToId, rootA.id);
    assert.equal((await legacy(bob, { parentId: rootA.id, postType: 'boost' })).boost.gestureId, rootA.id);
    const floor = (await publish(rootA.id, rootA.id, bob, { message: 'A longer reply creates a genuine Gesture floor.' })).subGesture;
    assert.equal(floor.isOwn, true);
    assert.equal((await detail(rootA.id, bob)).subGestures.find(row => row.id === floor.id).isOwn, true);
    await publish(rootA.id, floor.id, bob, {}, 403);
    await reply(rootA.id, floor.id, bob, {}, 403);
    await boost(floor.id, bob, '好', 403);
    await subscribe(floor.id, bob, 403);
    await call('/api/gestures', { action: 'react', id: floor.id }, bob, 403);
    for (const action of ['like', 'reaction']) await call('/api/comments', { action, id: floor.id }, bob, 403);
    for (const postType of ['comment', 'gesture', 'emoji', 'boost']) await legacy(bob, { parentId: rootA.id, replyToId: floor.id, postType }, 403);
    await legacy(bob, { parentId: floor.id }, 403);
    await legacy(bob, { quoteId: floor.id }, 403);
    await legacy(bob, { gestureId: floor.id, postType: 'boost' }, 403);
    await legacy(bob, { quote: { id: floor.id } }, 403);
    await legacy(bob, { parentId: rootA.id, replyToId: rootB.id }, 400);
    await legacy(bob, { rootId: rootB.id, parentId: floor.id }, 400);
    assert.equal((await subscribe(floor.id, alice)).subscribed, true);
    assert.equal((await subscribe(floor.id, alice)).subscribed, false);
    assert.equal((await reply(rootA.id, floor.id, alice)).subGesture.replyToId, floor.id);
    assert.equal((await legacy(alice, { parentId: rootA.id, quoteId: floor.id })).comment.replyToId, floor.id);
    await publish(rootA.id, floor.id, alice, { message: 'Author replying to another author inside their own discussion.' });
    await call('/api/gestures', { action: 'react', id: rootA.id, emoji: '❤️' }, bob);
    await call('/api/comments', { action: 'like', id: rootA.id }, bob);
    await call('/api/comments', { action: 'reaction', id: rootA.id, emoji: '💡' }, admin);
    await call('/api/gestures', { action: 'react', id: rootA.id, emoji: '💡' }, admin);
    await call('/api/gestures', { action: 'edit', id: rootA.id, message: 'Admin can still edit another author’s Gesture.' }, admin);
    await call('/api/comments', { action: 'create', slug: 'guestbook', parentId: rootA.id, message: 'Legacy reply to another author succeeds.' }, bob);

    const ownBoost = (await publish(rootA.id, rootA.id, bob)).boost;
    assert.equal(ownBoost.isOwn, true);
    assert.equal((await detail(rootA.id, bob)).boostsByGestureId[rootA.id].find(row => row.id === ownBoost.id).isOwn, true);
    assert.equal((await detail(rootA.id, admin)).boostsByGestureId[rootA.id].find(row => row.id === ownBoost.id).isOwn, false);
    const freshVisitor = await boost(rootA.id, '');
    assert.ok(freshVisitor.sessionToken);
    assert.equal((await detail(rootA.id, freshVisitor.sessionToken)).boostsByGestureId[rootA.id].find(row => row.id === freshVisitor.boost.id).isOwn, true);
    await reply(rootA.id, freshVisitor.boost.id, freshVisitor.sessionToken, {}, 403);
    const visitorBoost = (await call('/api/gestures', { action: 'boost', gestureId: rootA.id, content: '访客 Boost' }, visitor)).boost;
    assert.equal((await detail(rootA.id, visitor)).boostsByGestureId[rootA.id].find(row => row.id === visitorBoost.id).isOwn, true);
    await publish(rootA.id, visitorBoost.id, visitor, {}, 403);
    await publish(rootA.id, ownBoost.id, bob, {}, 403);
    await call('/api/comments', { action: 'create', slug: 'guestbook', parentId: rootA.id, replyToId: ownBoost.id, message: 'Own Boost legacy bypass' }, bob, 403);

    // The owner of the parent Gesture can answer somebody else’s scoped Boost, even with one character.
    const boostReply = (await publish(rootA.id, ownBoost.id, alice, {
      quoteId: ownBoost.id,
      quote: { id: 'forged', authorName: 'forged', excerpt: 'forged', type: 'boost' },
    })).subGesture;
    assert.equal(boostReply.postType, 'gesture');
    assert.equal(boostReply.replyToId, ownBoost.id);
    assert.equal(boostReply.quote.authorName, 'bob');
    assert.equal(boostReply.quote.excerpt, ownBoost.content);
    assert.equal(boostReply.replyToBoost.id, ownBoost.id);
    assert.equal(boostReply.replyToBoost.type, 'boost');
    const restored = (await detail(rootA.id, alice)).subGestures.find(row => row.id === boostReply.id);
    assert.deepEqual(restored.replyToBoost, boostReply.replyToBoost);
    assert.equal(restored.message, '好');
    // A Boost never becomes replyable by its own author. The other person's Gesture is a distinct target.
    await publish(rootA.id, ownBoost.id, bob, {}, 403);
    await call('/api/gestures', { action: 'reply', rootId: rootA.id, replyToId: ownBoost.id, quoteId: ownBoost.id, message: '好' }, bob, 403);
    await call('/api/comments', { action: 'create', slug: 'guestbook', parentId: rootA.id, replyToId: ownBoost.id, message: '好' }, bob, 403);
    const continuation = (await publish(rootA.id, boostReply.id, bob, { action: 'reply' })).subGesture;
    assert.equal(continuation.postType, 'gesture');
    assert.equal(continuation.replyToId, boostReply.id);
    await call('/api/gestures', { action: 'delete', id: boostReply.id }, alice);
    await publish(rootA.id, ownBoost.id, bob, {}, 403);

    const visitorReply = (await publish(rootA.id, visitorBoost.id, otherVisitor)).subGesture;
    assert.equal(visitorReply.postType, 'gesture');
    await publish(rootA.id, visitorBoost.id, visitor, {}, 403);
    const boostOnFloor = (await call('/api/gestures', { action: 'boost', gestureId: floor.id, content: '楼层 Boost' }, alice)).boost;
    const legacyBoostReply = await call('/api/comments', { action: 'create', slug: 'guestbook', parentId: rootA.id, replyToId: boostOnFloor.id, postType: 'boost', message: '好' }, bob);
    assert.equal(legacyBoostReply.comment.postType, 'gesture');
    assert.equal(legacyBoostReply.comment.replyToBoost.id, boostOnFloor.id);
    assert.equal(legacyBoostReply.comment.replyToBoost.gestureId, floor.id);
    assert.equal(legacyBoostReply.comment.replyToId, boostOnFloor.id);
    assert.equal(legacyBoostReply.comment.quoteId, boostOnFloor.id);
    const before = await detail(rootA.id, bob);
    const direct = (await reply(rootA.id, boostOnFloor.id, bob, { quote: { id: 'wrong', type: 'boost', excerpt: 'wrong' } })).subGesture;
    assert.equal(direct.parentId, rootA.id);
    assert.equal(direct.message, '好');
    assert.equal(direct.replyToId, boostOnFloor.id);
    assert.equal(direct.quoteId, boostOnFloor.id);
    assert.deepEqual(direct.replyToBoost, { id: boostOnFloor.id, type: 'boost', gestureId: floor.id, authorName: 'alice', authorAvatar: '/avatars/alice.png', excerpt: '楼层 Boost' });
    const after = await detail(rootA.id, bob);
    assert.equal(after.subGestures.length, before.subGestures.length + 1);
    assert.deepEqual(Object.values(after.boostsByGestureId).flat(), Object.values(before.boostsByGestureId).flat());
    assert.deepEqual(after.boostsByGestureId[direct.id], []);
    assert.deepEqual(after.subGestures.find(row => row.id === direct.id).replyToBoost, direct.replyToBoost);
    assert.deepEqual((await feed(bob)).comments.find(row => row.id === direct.id).replyToBoost, direct.replyToBoost);
    for (const fields of [{ quoteId: boostOnFloor.id }, { parentId: boostOnFloor.id }, { parentId: floor.id, quoteId: boostOnFloor.id }, { replyToId: boostOnFloor.id }]) {
      const row = (await legacy(bob, fields)).comment;
      assert.equal(row.postType, 'gesture');
      assert.deepEqual(row.replyToBoost, direct.replyToBoost);
    }
    await reply(rootA.id, boostOnFloor.id, aliceAgain, {}, 403);
    await legacy(aliceAgain, { quoteId: boostOnFloor.id }, 403);
    await legacy(aliceAgain, { parentId: floor.id, quoteId: boostOnFloor.id }, 403);
    await reply(rootA.id, boostOnFloor.id, visitor, { quoteId: ownBoost.id }, 400);
    await reply(rootA.id, boostOnFloor.id, visitor, { quoteId: rootA.id }, 400);
    await legacy(visitor, { parentId: rootB.id, replyToId: boostOnFloor.id }, 400);
    await legacy(visitor, { parentId: 'missing', replyToId: boostOnFloor.id }, 400);
    const userFeed = await call('/api/comments?action=user_feed', null, bob);
    const activity = userFeed.userComments.find(row => row.id === direct.id);
    assert.equal(activity.isOwn, true);
    assert.deepEqual(activity.replyToBoost, direct.replyToBoost);
    const strangerBoostReply = (await publish(rootA.id, boostOnFloor.id, visitor)).subGesture;
    assert.equal(strangerBoostReply.postType, 'gesture');

    await publish(rootB.id, ownBoost.id, alice, {}, 400);
    await publish(rootB.id, rootA.id, alice, {}, 400);
    await publish(rootB.id, rootB.id, alice, { quoteId: ownBoost.id }, 400);
    await publish(rootA.id, 'bst_nonexistent', alice, {}, 400);
    await call('/api/gestures', { action: 'delete', id: floor.id }, bob);
    await publish(rootA.id, boostOnFloor.id, bob, {}, 400);

    for (const limit of [8, 32]) {
      const scopedRoot = (await create(alice, { boostLimit: limit })).comment;
      const short = '字'.repeat(limit);
      assert.equal((await feed(bob)).comments.find(row => row.id === scopedRoot.id).boostLimit, limit);
      assert.equal((await publish(scopedRoot.id, scopedRoot.id, bob, { message: short })).boost.content, short);
      assert.equal((await boost(scopedRoot.id, bob, short)).boost.content, short);
      await boost(scopedRoot.id, bob, short + '长', 400);
      await boost(scopedRoot.id, bob, '字\n字', 400);
      await publish(scopedRoot.id, scopedRoot.id, bob, { publishMode: 'boost', message: short + '长' }, 400);
      const longFloor = (await publish(scopedRoot.id, scopedRoot.id, bob, { message: short + '长' })).subGesture;
      assert.equal(longFloor.postType, 'gesture');
      assert.equal((await boost(longFloor.id, alice, short)).boost.gestureId, longFloor.id);
      await boost(longFloor.id, alice, short + '长', 400);
      await legacy(alice, { parentId: longFloor.id, message: short + '长', postType: 'boost' }, 400);
    }
    const capped = (await create(alice, { boostLimit: 8 })).comment;
    const sub = (await publish(capped.id, capped.id, bob, { publishMode: 'gesture' })).subGesture;
    assert.equal(sub.message, '好', 'explicit short Gesture must not become a Boost');
    const short = '👩‍💻'.repeat(8);
    for (const [target, cap] of [[capped, 53], [sub, 44]]) {
      const send = (extra = {}, status = 200) => publish(capped.id, target.id, visitor, { message: short, ...extra }, status);
      for (const message of ['甲\n乙', '![图](x)', short + '字']) {
        await send({ publishMode: 'boost', message }, 400);
        assert.equal((await send({ message })).subGesture.replyToId, target.id);
      }
      await send({ publishMode: 'boost', quoteId: target.id }, 400);
      assert.equal((await send({ quoteId: target.id })).subGesture.quoteId, target.id);
      for (let i = 1; i < cap; i++) {
        assert.equal((await send({ publishMode: 'boost' })).boost.gestureId, target.id);
      }
      const contenders = await Promise.all([send(), send(), send()]);
      assert.equal(contenders.filter(row => row.boost).length, 1, `only the last of ${cap} slots is free`);
      assert.equal(contenders.filter(row => row.subGesture?.replyToId === target.id).length, 2);
      assert.equal((await send({ publishMode: 'boost' }, 409)).code, 'BOOST_CAP_REACHED');
      assert.equal((await boost(target.id, visitor, '满额', 409)).code, 'BOOST_CAP_REACHED');
      await legacy(visitor, { parentId: capped.id, replyToId: target.id, postType: 'boost' }, 409);
      assert.equal((await send({ publishMode: 'gesture' })).subGesture.replyToId, target.id);
      assert.equal((await detail(capped.id)).boostsByGestureId[target.id].length, cap);
    }
    const independent = (await reply(capped.id, sub.id, alice)).subGesture;
    assert.equal((await boost(independent.id, bob)).boost.gestureId, independent.id);
    console.log(`${storage}: per-target caps 53/44, simultaneous last slot, short Gesture choice and automatic fallback passed`);

    for (const size of [17, 30, 31]) await call('/api/comments', { action: 'create', slug: 'guestbook', postType: 'boost', message: '字'.repeat(size) }, visitor, size <= 30 ? 200 : 400);
    const publicBoost = (await call('/api/comments', { action: 'create', slug: 'guestbook', postType: 'boost', message: 'Public micro-post' }, otherVisitor)).comment;
    await call('/api/comments', { action: 'create', slug: 'guestbook', parentId: publicBoost.id, message: 'Public reply forbidden' }, alice, 400);
    await publish(rootA.id, publicBoost.id, alice, {}, 400);
    const publicFeed = await call('/api/comments?slug=guestbook');
    assert.ok(!publicFeed.comments.some(row => row.id === ownBoost.id || row.message === '访客 Boost'));
    await call('/api/gestures', { action: 'boost', gestureId: rootA.id, content: '字'.repeat(17) }, visitor, 400);
    await call('/api/gestures', { action: 'delete', id: rootB.id }, admin);

    const legacyAdmin = {
      id: 'legacy-site-owner', post_slug: 'guestbook', parent_id: null, post_type: 'gesture', author_id: 'legacy-admin-id',
      author_name: 'Shijianus', author_role: 'admin', message: 'Legacy site-owner identity', show_location: 1,
      likes_count: 0, status: 'published', created_at: '2026-08-08T09:00:00Z', updated_at: '2026-08-08T09:00:00Z',
    };
    await call('/__test__/seed', legacyAdmin);
    assert.equal((await detail(legacyAdmin.id, admin)).gesture.isOwn, true);
    await publish(legacyAdmin.id, legacyAdmin.id, admin, {}, 403);
    await subscribe(legacyAdmin.id, admin, 403);
    const adminBoost = (await boost(rootA.id, admin)).boost;
    await reply(rootA.id, adminBoost.id, alice);
    await reply(rootA.id, adminBoost.id, adminToken, {}, 403);
    const visitorTarget = (await boost(rootVisitor.id, bob)).boost;
    assert.equal((await reply(rootVisitor.id, visitorTarget.id, visitor)).subGesture.replyToBoost.id, visitorTarget.id);
    const visitorFloor = (await reply(rootA.id, rootA.id, visitor)).subGesture;
    await subscribe(visitorFloor.id, visitor, 403);
    await reply(rootA.id, visitorFloor.id, visitor, {}, 403);
    const otherBoost = (await boost(visitorFloor.id, otherVisitor)).boost;
    assert.equal((await reply(rootA.id, otherBoost.id, visitor)).subGesture.replyToBoost.gestureId, visitorFloor.id);
    await reply(rootA.id, otherBoost.id, otherVisitor, {}, 403);
    const article = (await create(alice, { slug: 'local-article', postType: 'comment' })).comment;
    const articleReply = (await legacy(bob, { slug: 'local-article', parentId: article.id })).comment;
    assert.equal(articleReply.parentId, article.id);
    assert.equal(articleReply.postType, 'comment');
    await call('/api/comments', { action: 'like', id: article.id }, bob);
    await call('/api/comments', { action: 'like', id: article.id }, visitor, 403);
    await subscribe(article.id, bob, 404);
    await subscribe(floor.id, alice, 404);
    await boost(floor.id, alice, '好', 404);
    console.log(`PASS ${storage}: ${checks} local requests ${JSON.stringify(responses)} | ownership, explicit reply/boost, legacy comments and publishMode, Boost binding, subscriptions, accounts, visitors, admin, per-thread limits`);
  } finally {
    await worker.dispose();
  }
}
