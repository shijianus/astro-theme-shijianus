import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';

if (!process.env.GESTURE_BASE_URL) {
  const { withGuestbook } = await import('./guestbook-test-server.mjs');
  await withGuestbook(async ({page,base,add}) => {
    await add('public_api_root','本地公共 API 回归主贴。');
    const create=data=>page.request.post(base+'/api/comments',{data:{action:'create',slug:'guestbook',...data}});
    for(const n of [17,30,31]) assert.equal((await create({postType:'boost',message:'字'.repeat(n)})).status(),n<=30?200:400);
    const scoped=await page.request.post(base+'/api/gestures',{data:{action:'boost',gestureId:'public_api_root',content:'详情短评隔离'}});
    assert.equal(scoped.status(),200);
    assert.equal((await page.request.post(base+'/api/gestures',{data:{action:'boost',gestureId:'public_api_root',content:'字'.repeat(17)}})).status(),400);
    const comments=await(await page.request.get(base+'/api/comments?slug=guestbook')).json();
    assert.ok(comments.ok);
    assert.ok(!comments.comments.some(n=>n.message==='详情短评隔离'));
    const detail=await(await page.request.get(base+'/api/gestures?id=public_api_root&trackView=0')).json();
    assert.equal(detail.boostsByGestureId.public_api_root.length,1);
    assert.equal(detail.subGestures.length,0);
    console.log('PASS: real local public API 17/30 accepted, 31 rejected; detail 16 limit and storage isolation. No remote writes.');
  });
} else {
const production = 'https://blog.epocanvas.com';
const preview = new URL(process.env.GESTURE_BASE_URL).origin;
const responses = await Promise.all([production, preview].map(base => fetch(base + '/api/comments?slug=guestbook', {
  signal: AbortSignal.timeout(60000),
})));
for (const response of responses) assert.equal(response.status, 200);
const [original, restored] = await Promise.all(responses.map(response => response.json()));
assert.ok(original.ok && restored.ok);
const normalize = data => data.comments.map(({ id, postType, message, parentId }) => ({
  id, postType, message, parentId,
})).sort((a, b) => a.id.localeCompare(b.id));
assert.deepEqual(normalize(restored), normalize(original));
const result = { production, preview, samePublicPostsAndBoosts: true,
  comments: restored.comments.length,
  boosts: restored.comments.filter(row => row.postType === 'boost').length };
await writeFile(process.env.GESTURE_API_OUTPUT || 'reports/gesture-reading-v2/public-api.json', JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify(result));

}
