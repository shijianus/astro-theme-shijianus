import assert from 'node:assert/strict';
import { expect } from '@playwright/test';
import { withGuestbook } from './guestbook-test-server.mjs';

async function assertMinimumTargets(scope, name) {
  const targets = await scope.locator('button').evaluateAll((buttons) => buttons
    .filter((button) => button.checkVisibility({ visibilityProperty: true }))
    .map((button) => {
      const rect = button.getBoundingClientRect();
      return { label: button.getAttribute('aria-label') || button.title || button.textContent.trim(), width: rect.width, height: rect.height };
    }));
  assert.ok(targets.length, name + ' has visible controls');
  assert.deepEqual(targets.filter(({ width, height }) => width < 43.99 || height < 43.99), [], JSON.stringify({ name, targets }));
  return targets.length;
}

await withGuestbook(async ({ page, base, add, db, errors, ctx }) => {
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

  await add('cap_root', '检查短回复在满额楼层上的发布行为。', { boost_limit: 8 });
  await add('cap_floor', '这是需要单独计数的楼层。', { parent_id: 'cap_root', reply_to_id: 'cap_root' });
  await add('cap_race', '最后一个名额被其他读者使用。', { boost_limit: 8 });
  for (const [id, count] of [['cap_root', 53], ['cap_floor', 44], ['cap_race', 52]]) {
    await db.batch(Array.from({ length: count }, (_, i) => db.prepare(
      'INSERT INTO boosts (id,gesture_id,user_id,author_name,content) VALUES (?,?,?,?,?)',
    ).bind(`${id}_${i}`, id, 'local_reader', '读者', `短评 ${i}`)));
  }

  const quoted = (await (await publish('legacy', '引用', { quoteId: 'legacy' })).json()).subGesture;
  assert.equal(quoted.quoteId, 'legacy');
  const attachment = (await (await publish('legacy', '![图](/x.png)')).json()).subGesture;
  assert.equal(attachment.parentId, 'legacy');

  await page.goto(base + '/guestbook/');
  await page.getByRole('button', { name: '发布 Gesture' }).first().click();
  await page.getByPlaceholder('标题（可选）').fill('浏览器自定义阈值');
  await page.getByPlaceholder('说点什么...').fill('这条主帖用于确认统一编辑器自动判断的反馈和结果。');
  const limitField = page.getByRole('spinbutton', { name: /Boost 字数上限/ });
  await expect(limitField).toHaveValue('16');
  await limitField.fill('8');
  await page.locator('.gb-submit-btn').click();
  await expect(page.locator('[data-detail-loaded]')).toBeVisible();
  await expect(page.locator('.gd-zone1-title')).toHaveText('浏览器自定义阈值');
  const owner = page;
  const root = owner.locator('#floor-1');
  const assertOwn = async (floor) => {
    await expect(floor.locator('.is-reply-primary, .gd-boost-trigger, [aria-label="Pulse"]')).toHaveCount(0);
    await floor.getByRole('button', { name: '更多操作' }).click();
    await expect(floor.getByTitle('分享 Gesture')).toBeVisible();
    await expect(floor.locator('[title*="书签"], [title*="追踪"]')).toHaveCount(0);
    await floor.getByRole('button', { name: '更多操作' }).click();
  };
  await assertOwn(root);
  const reader = await ctx.browser().newContext({ viewport: { width: 390, height: 844 } });
  await reader.route('**/*', (route) => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
  page = await reader.newPage();
  page.setDefaultTimeout(9000);
  page.on('pageerror', e => errors.push(e.message));
  const open = async (p) => {
    await p.goto(owner.url());
    await expect(p.locator('[data-detail-loaded]')).toBeVisible();
    await expect(p.locator('.gd-reply-composer, .gd-bottom-actions')).toHaveCount(0);
    await expect(p.locator('body')).not.toContainText('SubGesture');
  };
  await open(page);
  const draft = page.getByRole('textbox', { name: '发布内容' });
  const submission = page.locator('.gd-submit-reply-btn');
  const kind = page.locator('.gd-publish-kind');
  const shot = async (p, name) => {
    if (process.env.GESTURE_SHOTS) await p.screenshot({path: process.env.GESTURE_SHOTS + '/' + name + '.png'});
  };
  await page.locator('#floor-1 .is-reply-primary').click();
  console.log('mobile composer: ' + await assertMinimumTargets(page.locator('.gd-reply-composer'), 'mobile composer') + ' touch targets at least 44 × 44');
  await page.locator('.gd-reply-composer').getByTitle('表情').click();
  console.log('emoji picker: ' + await assertMinimumTargets(page.locator('.gd-popover-panel'), 'emoji picker') + ' touch targets at least 44 × 44');
  await page.keyboard.press('Escape');
  await draft.fill('👩‍💻'.repeat(8));
  await expect(kind).toHaveText('Boost / Gesture 可选');
  await expect(submission).toHaveCount(2);
  await shot(page, 'mobile');
  await page.locator('.gd-submit-reply-btn[data-publish-mode="boost"]').click();
  await expect(page.locator('#floor-1 .gd-zone3-boost')).toContainText('👩‍💻'.repeat(8));
  await expect(page.locator('.gd-boost-entry .gd-boost-trigger')).toHaveCount(0);
  await page.locator('#floor-1 .is-reply-primary').click();
  await draft.fill('字'.repeat(9));
  await expect(kind).toHaveText('Gesture');
  await expect(submission).toHaveCount(1);
  await submission.click();
  await expect(page.locator('#floor-2 .gd-floor-markdown')).toHaveText('字'.repeat(9));
  await assertOwn(page.locator('#floor-2'));
  await owner.reload();
  await expect(root.locator('.gd-boost-entry .gd-boost-trigger')).toBeVisible();
  await root.locator('.gd-boost-entry .gd-boost-trigger').click();
  const ownDraft = owner.locator('.gd-reply-textarea');
  const send = owner.locator('.gd-submit-reply-btn');
  await ownDraft.fill('谢谢！');
  await expect(owner.locator('.gd-publish-kind')).toHaveText('Gesture');
  await expect(owner.locator('.gd-submit-reply-btn--boost')).toHaveCount(0);
  await shot(owner, 'boost-reply');
  await send.click();
  await expect(owner.locator('#floor-3 .gd-floor-markdown')).toHaveText('谢谢！');
  await expect(owner.locator('#floor-3')).toContainText('👩‍💻');
  await root.locator('.gd-boost-reply-count').click();
  await expect(root).toContainText('谢谢！');
  await root.locator('.gd-boost-reply-count').click();
  const second = owner.locator('#floor-2');
  await second.getByTitle('更多操作').click();
  await shot(owner, 'actions');
  await second.getByTitle('加入书签').click();
  await second.getByTitle('更多操作').click();
  await second.getByTitle('移出书签').click();
  await second.locator('.is-reply-primary').click();
  await ownDraft.fill('恰好八字用作短评');
  await expect(owner.locator('.gd-publish-kind')).toHaveText('Boost / Gesture 可选');
  await expect(owner.locator('.gd-submit-reply-btn')).toHaveCount(2);
  await owner.getByTitle('最小化编辑器').click();
  await root.locator('.gd-boost-entry .gd-boost-trigger').click();
  await expect(ownDraft).toHaveValue('');
  await expect(root.locator('.gd-boost-entry .gd-icon-btn.gd-boost-trigger')).toHaveCount(1);
  await expect(owner.locator('.gd-zone4-action-bar .gd-boost-trigger, .gd-zone3-boost > .gd-boost-trigger')).toHaveCount(0);
  await owner.getByTitle('关闭并保留草稿').click();
  await second.locator('.is-reply-primary').click();
  await expect(ownDraft).toHaveValue('恰好八字用作短评');
  await owner.locator('.gd-submit-reply-btn[data-publish-mode="boost"]').click();
  await expect(second.locator('.gd-zone3-boost')).toContainText('恰好八字用作短评');
  await second.locator('.is-reply-primary').click();
  await ownDraft.fill('用短句开新楼');
  await expect(send).toHaveCount(2);
  await owner.getByRole('button', { name: '发布 Gesture', exact: true }).click();
  await expect(owner.locator('#floor-4 .gd-floor-markdown')).toHaveText('用短句开新楼');
  await expect(owner.locator('#floor-4 .gd-reply-target-pill')).toBeVisible();
  await page.reload();
  await page.locator('#floor-3').getByRole('button', { name: 'Pulse', exact: true }).click();
  const picker = page.getByRole('dialog', { name: '选择 Pulse' });
  await picker.getByRole('button', { name: 'Pulse ❤️' }).click();
  await expect(page.locator('#floor-3 .gd-agg-emoji-pill')).toContainText('❤️');
  await page.locator('#floor-3').getByTitle('更多操作').click();
  await expect(page.locator('#floor-3').getByTitle('加入书签')).toBeInViewport();
  await shot(page, 'mobile-actions');
  await page.locator('#floor-3').getByTitle('加入书签').click();
  await page.locator('#floor-3 .is-reply-primary').click();
  await page.locator('.gd-reply-composer input[type=file]').setInputFiles('public/favicon.png');
  await expect(page.locator('.gd-thumb-item img')).toBeVisible();
  await expect(kind).toHaveText('Gesture');
  await page.locator('.gd-submit-reply-btn[data-publish-mode="gesture"]').click();
  const publishedImage = page.locator('#floor-5 .gd-floor-markdown img');
  await expect(publishedImage).toBeVisible();
  await expect.poll(() => publishedImage.evaluate(img => img.naturalWidth)).toBeGreaterThan(0);
  console.log('PASS: local image attachment published and loaded');

  await page.goto(base + '/guestbook/#gesture-cap_root');
  for (const [floor, cap] of [[1, 53], [2, 44]]) {
    const target = page.locator(`#floor-${floor}`);
    await target.getByRole('button', { name: '回复', exact: true }).click();
    await draft.fill('满额后继续');
    await expect(kind).toHaveText('Gesture');
    await expect(page.locator('.gd-char-count')).toContainText(`Boost 已满（${cap} 条）`);
    await expect(submission).toHaveCount(1);
    await expect(submission).toHaveText('回复');
    await submission.click();
    await expect(page.locator(`#floor-${floor + 2} .gd-floor-markdown`)).toHaveText('满额后继续');
  }

  await page.goto(base + '/guestbook/#gesture-cap_race');
  await page.locator('[data-gesture-id="cap_race"] .is-reply-primary').click();
  await draft.fill('最后一条');
  await expect(submission).toHaveCount(2);
  const competing = await publish('cap_race', '竞争占位', { publishMode: 'boost' });
  assert.equal(competing.status(), 200, await competing.text());
  await page.locator('.gd-submit-reply-btn[data-publish-mode="boost"]').click();
  await expect(page.locator('.gd-char-count')).toContainText('Boost 已满（53 条）');
  await expect(draft).toHaveValue('最后一条');
  await expect(submission).toHaveCount(1);
  await submission.click();
  await expect(page.locator('#floor-2 .gd-floor-markdown')).toHaveText('最后一条');
  console.log('PASS: full targets offer Gesture only; a lost last slot keeps the draft for confirmation');

  await reader.close();
  assert.deepEqual(errors, []);
  console.log('PASS: independent author and reader, automatic publishing, own actions, Boost context, floor menus, drafts, bookmarks and Pulse');
});
