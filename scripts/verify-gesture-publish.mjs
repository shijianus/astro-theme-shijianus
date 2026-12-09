import assert from 'node:assert/strict';
import { expect } from '@playwright/test';
import { withGuestbook } from './guestbook-test-server.mjs';

await withGuestbook(async ({ page, base, add }) => {
  await add('legacy', '现有讨论的默认规则。');
  await add('outside', '另一条讨论。');
  const create = (boostLimit) => page.request.post(base + '/api/comments', {
    data: { action: 'create', slug: 'guestbook', postType: 'gesture', message: '这是为了检查发布规则而创建的本地主题。', boostLimit },
  });
  const publish = (rootId, message, details = {}) => page.request.post(base + '/api/gestures', {
    data: { action: 'publish', rootId, message, ...details },
  });

  for (const invalid of [7, 33, 16.5, '16']) assert.equal((await create(invalid)).status(), 400);

  for (const limit of [8, 16, 32]) {
    const created = limit === 16 ? null : await create(limit);
    if (created) assert.equal(created.status(), 200, await created.text());
    const id = created ? (await created.json()).comment.id : 'legacy';
    const short = '字'.repeat(limit);
    const long = short + '长';
    const boost = await (await publish(id, short)).json();
    assert.equal(boost.boost?.content, short);
    const floor = (await (await publish(id, long)).json()).subGesture;
    assert.equal(floor.parentId, id);
    const nestedBoost = (await (await publish(id, short, { replyToId: floor.id })).json()).boost;
    assert.equal(nestedBoost.gestureId, floor.id);
    const nested = (await (await publish(id, long, { replyToId: floor.id })).json()).subGesture;
    assert.equal(nested.parentId, id);
    assert.equal(nested.replyToId, floor.id);
    const thread = await (await page.request.get(base + '/api/gestures?id=' + id + '&trackView=0')).json();
    assert.equal(thread.gesture.boostLimit, limit);
    assert.equal(thread.boostsByGestureId[floor.id][0].content, short);
    assert.equal(thread.subGestures.length, 2);
    assert.equal((await publish(id, '跨主题', { replyToId: 'outside' })).status(), 400);
    console.log(limit + ' 字边界，主帖和子楼层均通过');
  }

  const quoted = (await (await publish('legacy', '引用', { quoteId: 'legacy' })).json()).subGesture;
  assert.equal(quoted.quoteId, 'legacy');
  const attachment = (await (await publish('legacy', '![图](/x.png)')).json()).subGesture;
  assert.equal(attachment.parentId, 'legacy');

  await page.goto(base + '/guestbook/');
  await page.getByRole('button', { name: '发布留言' }).first().click();
  await page.getByPlaceholder('标题（可选）').fill('浏览器自定义阈值');
  await page.getByPlaceholder('说点什么...').fill('这条主帖用于确认统一编辑器自动判断的反馈和结果。');
  const limitField = page.getByRole('spinbutton', { name: /Boost 字数上限/ });
  await expect(limitField).toHaveValue('16');
  await limitField.fill('8');
  await page.locator('.gb-submit-btn').click();
  await expect(page.locator('[data-detail-loaded]')).toBeVisible();
  await expect(page.locator('.gd-zone1-title')).toHaveText('浏览器自定义阈值');
  await page.setViewportSize({ width: 390, height: 844 });
  const draft = page.getByRole('textbox', { name: '发布内容' });
  const submission = page.locator('.gd-submit-reply-btn');
  const kind = page.locator('.gd-publish-kind');
  await page.locator('#floor-1').getByRole('button', { name: '发布到主帖' }).click();
  await draft.fill('👩‍💻'.repeat(8));
  await expect(kind).toHaveText('Boost');
  await submission.click();
  await expect(page.locator('#floor-1 .gd-zone3-boost')).toContainText('👩‍💻'.repeat(8));
  await page.locator('#floor-1').getByRole('button', { name: '发布到主帖' }).click();
  await draft.fill('字'.repeat(9));
  await expect(kind).toHaveText('SubGesture');
  await submission.click();
  await expect(page.locator('#floor-2 .gd-floor-markdown')).toHaveText('字'.repeat(9));
  await page.locator('#floor-2').getByRole('button', { name: '发布到该楼层' }).click();
  await draft.fill('恰好八字用作短评');
  await expect(kind).toHaveText('Boost');
  await submission.click();
  await expect(page.locator('#floor-2 .gd-zone3-boost')).toContainText('恰好八字用作短评');
  await page.locator('#floor-2').getByRole('button', { name: '发布到该楼层' }).click();
  await draft.fill('楼'.repeat(9));
  await submission.click();
  await expect(page.locator('#floor-3 .gd-reply-target-pill')).toBeVisible();
  await page.locator('#floor-3').getByRole('button', { name: 'Pulse', exact: true }).click();
  const picker = page.getByRole('dialog', { name: '选择 Pulse' });
  await picker.getByRole('button', { name: 'Pulse ❤️' }).click();
  await expect(page.locator('#floor-3 .gd-agg-emoji-pill')).toContainText('❤️');
  console.log('PASS: browser creates a custom-limit Gesture, publishes Boost and SubGesture, and applies Pulse');
});
