import { assertReadingColors, rgb } from './gesture-reading-contracts.mjs';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { expect } from '@playwright/test';
import { sizes, withGuestbook } from './guestbook-test-server.mjs';

await withGuestbook(async ({ db, page, base, add, errors }) => {
  await page.addInitScript(() => {
    try {
      if (!localStorage.getItem('shijianus-theme')) localStorage.setItem('shijianus-theme', 'dark');
    } catch {}
  });
  const path = base + '/guestbook/#gesture-';
  const shots = process.env.GESTURE_SHOTS;
  if (shots) await mkdir(shots, { recursive: true });

  const shot = async (name, target) => {
    if (!shots) return;
    if (target) {
      await target.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    }
    await page.evaluate(() => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    });
    await page.screenshot({ path: shots + '/' + name + '.png', animations: 'disabled' });
  };

  const req = (payload, token) =>
    page.request.post(base + '/api/gestures', {
      data: payload,
      headers: token ? { 'X-Comment-Session-Token': token } : {},
    });
  const detail = async (id) =>
    (await page.request.get(base + '/api/gestures?id=' + id + '&trackView=0')).json();

  // 1. Verify legacy pinned_welcome_official AI self-praise & fake links are cleanly normalized non-destructively
  assert.equal((await detail('pinned_welcome_official')).ok, false);
  const welcome = 'pinned_welcome_official';
  await add(
    welcome,
    `欢迎在此留下你的足迹、想法与问候，探讨技术、交流灵感或随心闲聊，期待与你的每一次思想碰撞！✨

在这里你可以自由开启话题（Gesture）、发送短评微语（Boost），或者通过右侧时间轴滑块快速穿梭于长篇讨论之中。相关参考：[博客功能与内容格式指南](/posts/content-formats-and-markup-mastery/) 与 [社区规范与等级体系](/community/identity-levels-and-badges/)。`,
    {
      title: '🌟 欢迎来到读者留言与交流广场',
      tags: JSON.stringify(['官方置顶', '随心闲聊']),
      status: 'pinned',
      created_at: '2026-08-03T08:15:00.000Z',
      updated_at: '2026-08-04T10:30:00.000Z',
      author_id: 'admin',
      author_name: 'shijianus',
      author_avatar: '/media/shijianus/avatar.jpg',
      author_role: 'admin',
      views_count: 1283,
      edit_count: 2,
      likes_count: 19,
      reactions: JSON.stringify({
        summary: { '👍': 8, '❤️': 5, '🚀': 4, '💡': 2 },
        users: { reader_alice: '👍', reader_bob: '🚀' },
        userProfiles: { reader_alice: { name: 'Alice' }, reader_bob: { name: 'Bob_Dev' } },
      }),
    },
  );
  await add('reply_floor_2_official', '体验了右侧的长条百分比楼层滑块，拖拽和点击跳转指定楼层非常灵敏！', {
    parent_id: welcome,
    reply_to_id: welcome,
    author_id: 'reader_alice',
    author_name: 'Alice',
    created_at: '2026-08-03T09:20:00.000Z',
    updated_at: '2026-08-03T09:20:00.000Z',
  });
  await add('reply_floor_3_official', '分级 Boost 把即时短评和深度长帖彻底解耦，单层暗色毛玻璃质感很舒服。', {
    parent_id: welcome,
    reply_to_id: welcome,
    author_id: 'reader_bob',
    author_name: 'Bob_Dev',
    created_at: '2026-08-03T11:45:00.000Z',
    updated_at: '2026-08-03T11:45:00.000Z',
  });
  await add('reply_floor_5_official', '## 补充测试数据\n\n顺便验证双粘性头像体验。', {
    parent_id: welcome,
    reply_to_id: 'reply_floor_2_official',
    quote_id: welcome,
    quote_source: JSON.stringify({
      id: welcome,
      floorIndex: 1,
      authorName: 'shijianus',
      excerpt: '期待与你的每一次思想碰撞！✨',
    }),
    author_id: 'reader_xiwang',
    author_name: 'Mr.XiWang',
    created_at: '2026-08-04T09:30:00.000Z',
    updated_at: '2026-08-04T09:30:00.000Z',
  });
  await db
    .prepare(
      "INSERT INTO boosts(id,gesture_id,user_id,author_name,author_avatar,content,created_at) VALUES ('boost_detail_op_1','pinned_welcome_official','reader_alice','Alice','','打卡报道！前排支持站长~','2026-08-03T08:30:00.000Z'), ('boost_detail_op_2','pinned_welcome_official','reader_bob','Bob_Dev','','星空背景太帅了！毛玻璃透出质感绝佳','2026-08-03T09:05:00.000Z')",
    )
    .run();

  // Real user comment on pinned_welcome_official MUST remain 100% untouched
  await add('reply_real_visitor', '这是真实访客留下的一条反馈，包含毛玻璃三个字也不能被误改。', {
    parent_id: welcome,
    reply_to_id: welcome,
    author_id: 'vis_real',
    author_name: '真实读者',
    created_at: '2026-08-05T10:00:00.000Z',
    updated_at: '2026-08-05T10:00:00.000Z',
  });

  const welcomeDetail = await detail(welcome);
  assert.equal(welcomeDetail.topicMap.viewsCount, 1283);
  assert.equal(welcomeDetail.subGestures.length, 4);
  assert.ok(!welcomeDetail.gesture.message.includes('博客功能与内容格式指南'));
  assert.ok(!welcomeDetail.gesture.message.includes('右侧时间轴滑块快速穿梭'));
  assert.ok(welcomeDetail.gesture.message.includes('npm run pages:build && npx wrangler pages dev dist'));
  assert.ok(!welcomeDetail.subGestures[0].message.includes('长条百分比楼层滑块'));
  assert.ok(!welcomeDetail.subGestures[1].message.includes('毛玻璃'));
  assert.ok(!welcomeDetail.subGestures[2].message.includes('双粘性头像'));
  assert.equal(
    welcomeDetail.subGestures[3].message,
    '这是真实访客留下的一条反馈，包含毛玻璃三个字也不能被误改。',
    'real visitor comment must never be touched by starter sanitization',
  );
  assert.equal(welcomeDetail.relatedLinks.length, 0);
  const opBoosts = welcomeDetail.boostsByGestureId[welcome];
  assert.equal(opBoosts.length, 2);
  assert.ok(opBoosts.every((b) => Array.from(b.content).length <= 16 && !b.content.includes('毛玻璃')));

  await page.goto(path + welcome);
  await expect(page.locator('#floor-1')).toBeVisible();
  await expect(page.locator('#floor-1 .gd-floor-markdown pre code')).toContainText('wrangler pages dev dist');
  await expect(page.locator('#floor-4 .gd-floor-markdown blockquote')).toContainText('最小复现');
  await shot('welcome-dark-1440', page.locator('.gd-topbar'));

  // 2. 6-Level Deep Reply Chain Stress Test (OP -> R1 -> R2 -> R3 -> R4 -> R5 -> R_sep -> R6 + R2_b, R3_b)
  await add('chain', '6 层深链回复主贴：用于验证双向无限链永久锁定 Depth = 1 且零横向阶梯溢出。', {
    title: '6 层深链双向回复压测',
    status: 'pinned',
    author_name: '站长',
    author_role: 'admin',
    created_at: '2026-08-10T08:00:00Z',
  });
  await add('c_r1', 'R1：直接回复主贴（OP 有 2 条直接回复：R1 与 R_sep）。', {
    parent_id: 'chain',
    reply_to_id: 'chain',
    author_name: 'L1_Alpha',
    created_at: '2026-08-10T08:01:00Z',
  });
  await add('c_r2', 'R2：回复 R1，且自身有 2 条直接回复。', {
    parent_id: 'chain',
    reply_to_id: 'c_r1',
    author_name: 'L2_Beta',
    created_at: '2026-08-10T08:02:00Z',
  });
  await add('c_r2b', 'R2_b：同样回复 R1，触发 R1 展示 2 条回复 ▾。', {
    parent_id: 'chain',
    reply_to_id: 'c_r1',
    author_name: 'L2_Gamma',
    created_at: '2026-08-10T08:03:00Z',
  });
  await add('c_r3', 'R3：回复 R2，且有 2 条后续回复。', {
    parent_id: 'chain',
    reply_to_id: 'c_r2',
    author_name: 'L3_Delta',
    created_at: '2026-08-10T08:04:00Z',
  });
  await add('c_r3b', 'R3_b：同样回复 R2。', {
    parent_id: 'chain',
    reply_to_id: 'c_r2',
    author_name: 'L3_Epsilon',
    created_at: '2026-08-10T08:05:00Z',
  });
  await add('c_r4', 'R4：回复 R3，且唯一回复 R5 紧邻正下方，因此 R4 应自动隐藏 1 条回复。', {
    parent_id: 'chain',
    reply_to_id: 'c_r3',
    author_name: 'L4_Zeta',
    created_at: '2026-08-10T08:06:00Z',
  });
  await add('c_r5', 'R5：回复 R4，因被 R_sep 隔开，R5 与 R6 非紧邻。', {
    parent_id: 'chain',
    reply_to_id: 'c_r4',
    author_name: 'L5_Eta',
    created_at: '2026-08-10T08:07:00Z',
  });
  await add('c_rsep', 'R_sep：回复 OP 的分隔楼层，令 R5 与 R6 保持跨楼距离。', {
    parent_id: 'chain',
    reply_to_id: 'chain',
    author_name: 'Mid_Sep',
    created_at: '2026-08-10T08:08:00Z',
  });
  await add('c_r6', 'R6：跨楼回复 R5，测试连续向上展开 R5 → R4 → R3 → R2 同列垂直堆叠。', {
    parent_id: 'chain',
    reply_to_id: 'c_r5',
    author_name: 'L6_Theta',
    created_at: '2026-08-10T08:09:00Z',
  });

  await page.goto(path + 'chain');
  await expect(page.locator('#floor-10')).toBeVisible();

  // Adjacent floor anti-duplication (suppress_reply_directly_below):
  // R3 (#floor-5) has 1 reply (R4 at #floor-7? Wait: R3b is #floor-6, so R4 is #floor-7 non-adjacent to R3! R4 #floor-7 has 1 reply R5 #floor-8 directly below -> R4 suppresses!)
  await expect(page.locator('#floor-1 .gd-direct-replies-btn')).toHaveText('2 条回复');
  await expect(page.locator('#floor-2 .gd-direct-replies-btn')).toHaveText('2 条回复');
  await expect(page.locator('#floor-3 .gd-direct-replies-btn')).toHaveText('2 条回复');
  await expect(page.locator('#floor-7 .gd-direct-replies-btn')).toHaveCount(0); // R4 -> sole reply R5 at #floor-8 directly below
  await expect(page.locator('#floor-8 .gd-direct-replies-btn')).toHaveText('1 条回复'); // R5 -> R6 separated by R_sep

  // Downward 1-to-N non-recursive jump: expand OP -> click "2 条后续回复 →" on R1 -> jumps to #floor-2 and expands R1's 1-to-N list
  await page.locator('#floor-1 .gd-direct-replies-btn').click();
  const opChildrenCtx = page.locator('#floor-1 .gd-reply-context.is-children');
  await expect(opChildrenCtx).toBeVisible();
  const followupBtn = opChildrenCtx.locator('.gd-context-followup-btn').first();
  await expect(followupBtn).toContainText('2 条后续回复');
  await followupBtn.click();
  await expect(page.locator('.gd-return')).toBeVisible();
  await expect(page.locator('#floor-2')).toBeInViewport();
  await expect(page.locator('#floor-2 .gd-reply-context.is-children')).toBeVisible();
  assert.equal(
    await page.locator('.gd-reply-context .gd-reply-context').count(),
    0,
    '1-to-N reply context must NEVER nest inline',
  );
  await page.locator('.gd-return').click();
  await expect(page.locator('.gd-return')).toHaveCount(0);
  await page.locator('#floor-1').getByLabel('收起直接回复', { exact: true }).click();
  await page.locator('#floor-2').getByLabel('收起直接回复', { exact: true }).click();

  // Upward 1-to-1 flat vertical stacking: on R6 (#floor-10), expand R5 -> R4 -> R3 -> R2
  await page.locator('#floor-10 .gd-reply-target-pill').click();
  const r6ParentCtx = page.locator('#floor-10 .gd-reply-context.is-parent');
  await expect(r6ParentCtx.locator('.gd-context-entry')).toHaveCount(1);
  for (const expectedAncestor of ['L4_Zeta', 'L3_Delta', 'L2_Beta']) {
    const ancestorBtn = r6ParentCtx.locator('.gd-context-ancestor-btn');
    await expect(ancestorBtn).toContainText(expectedAncestor);
    await ancestorBtn.click();
  }
  await expect(r6ParentCtx.locator('.gd-context-entry')).toHaveCount(4);
  assert.equal(
    await page.locator('.gd-reply-context .gd-reply-context').count(),
    0,
    'upward parent trace must stack flatly in Depth = 1 with zero nested containers',
  );

  const chainMetrics = await r6ParentCtx.evaluate((ctx) => {
    const entries = [...ctx.querySelectorAll('.gd-context-entry')];
    const lefts = entries.map((e) => e.getBoundingClientRect().x);
    const railStyle = getComputedStyle(ctx, '::before');
    const ctxRect = ctx.getBoundingClientRect();
    const railCenter = ctxRect.left + parseFloat(railStyle.left) + parseFloat(railStyle.width) / 2;
    const avatarCenters = entries.map((e) => {
      const r = e.querySelector('.gd-avatar').getBoundingClientRect();
      return r.left + r.width / 2;
    });
    const collapseRect = ctx.querySelector('.gd-context-parent-collapse').getBoundingClientRect();
    return {
      overflow: document.documentElement.scrollWidth - window.innerWidth,
      entryLeftDelta: Math.max(...lefts) - Math.min(...lefts),
      railWidth: railStyle.width,
      railColor: railStyle.backgroundColor,
      railCenterDelta: Math.max(
        ...avatarCenters.map((c) => Math.abs(c - railCenter)),
        Math.abs(collapseRect.left + collapseRect.width / 2 - railCenter),
      ),
    };
  });
  assert.equal(chainMetrics.overflow, 0);
  assert.ok(chainMetrics.entryLeftDelta <= 0.5, 'all 4 stacked ancestors must share 0px left axis: ' + JSON.stringify(chainMetrics));
  assert.equal(chainMetrics.railWidth, '1px');
  assert.ok(chainMetrics.railColor !== 'rgba(0, 0, 0, 0)', 'context rail remains visible');
  assert.ok(chainMetrics.railCenterDelta <= 0.5, JSON.stringify(chainMetrics));
  await shot('chain-6level-dark-1440', r6ParentCtx);

  // Verify scroll compensation when collapsing entire 4-ancestor stack
  await page.locator('#floor-10 .gd-floor-markdown').evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
  const r6BodyBefore = (await page.locator('#floor-10 .gd-floor-markdown').boundingBox()).y;
  await r6ParentCtx.locator('.gd-context-parent-collapse').click();
  await expect(r6ParentCtx).toHaveCount(0);
  const r6BodyAfter = (await page.locator('#floor-10 .gd-floor-markdown').boundingBox()).y;
  assert.ok(Math.abs(r6BodyAfter - r6BodyBefore) <= 4, `collapse compensation delta: ${r6BodyAfter - r6BodyBefore}`);

  // Zero horizontal overflow with 6-level thread across 1024px & 390px
  for (const [w, h] of [[1024, 768], [390, 844]]) {
    await page.setViewportSize({ width: w, height: h });
    await page.waitForTimeout(80);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
  }
  await page.setViewportSize({ width: 1440, height: 900 });

  // 3. Full geometry, seamless dark veil, structural bones, 1024/1150 right clearance, Topic Footer & 390px mobile audit
  await add('other', '这段文字有一个实际的标题。', { title: '夜读时的摘记' });
  await add('other_reply', '补充一段。', { parent_id: 'other' });
  const message =
    '夜读时记下的问题，常常会在下一次讨论中找到答案。\n\n' +
    '[读者的摘记](/guestbook/#gesture-other) 和 [后续回复](/guestbook/#gesture-other-floor-2)。\n\n' +
    '> 先读正文，再回到上下文。\n\n- 保留引用\n- 回到楼层\n\n行内公式 $a^2+b^2=c^2$。';
  await add('reading', message, {
    title: '读书笔记里的引用，你会怎样整理？',
    status: 'pinned',
    author_name: '南山',
    tag: 'ideas',
  });
  await add('r2', '我会给每条摘记留一个可以回到原文的位置。', {
    parent_id: 'reading',
    reply_to_id: 'reading',
    author_name: '江澄',
    created_at: '2026-08-08T09:30:00Z',
  });
  await add('r3', '同意，紧邻上一楼回复时无需右上角徽章干扰视线。', {
    parent_id: 'reading',
    reply_to_id: 'r2',
    author_name: '山禾',
    quote_id: 'reading',
    quote_source: JSON.stringify({ id: 'reading', authorName: '南山', excerpt: '夜读时记下的问题' }),
    created_at: '2026-08-09T09:00:00Z',
  });
  await add('r4', '跨楼层回复二楼时，右上角才展示 16px 头像徽章并支持原地展开父楼。', {
    parent_id: 'reading',
    reply_to_id: 'r2',
    author_name: '青岚',
    created_at: '2026-08-09T10:00:00Z',
  });
  for (let n = 0; n < 4; n++) {
    await req({ action: 'boost', gestureId: 'reading', content: '摘记 ' + (n + 1), authorName: '小河' });
  }
  for (const [i, e] of ['👍', '❤️', '🚀', '💡'].entries()) {
    await req({ action: 'react', id: 'reading', emoji: e, authorName: '读者' + i }, 'local-reader-' + i);
  }

  await page.goto(path + 'reading');
  const op = page.locator('#floor-1');
  await expect(op).toContainText('夜读时记下');
  await expect(op.locator('.katex')).toBeVisible();

  const auditSizes = [
    [1920, 1080],
    [1440, 900],
    [1280, 800],
    [1150, 800],
    [1024, 768],
    [768, 1024],
    [390, 844],
    [360, 800],
  ];

  for (const [width, height] of auditSizes) {
    await page.setViewportSize({ width, height });
    await page.mouse.move(0, 0);
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    await page.waitForTimeout(80);

    const geometry = await page.evaluate(() => {
      const q = (s) => document.querySelector(s);
      const rect = (s) => q(s).getBoundingClientRect();
      const cs = (s) => getComputedStyle(q(s));
      const mainX = rect('.gd-zone1-title').x;
      const textX = rect('#floor-1 .gd-floor-markdown').x;
      const shell = q('.gd-detail-shell');
      const grid = q('.gd-detail-grid');
      const gridStyle = getComputedStyle(grid);
      const canvas = q('.gd-reading-canvas');
      const canvasStyle = getComputedStyle(canvas);
      const topbar = q('.gd-topbar');
      const aside = q('.gd-timeline-aside');
      const tlBell = q('.gd-timeline-aside [aria-label*="订阅"]');
      const tlBellRect = tlBell ? tlBell.getBoundingClientRect() : null;
      const rightside = q('#rightside');
      const rightsideRect = rightside ? rightside.getBoundingClientRect() : null;
      const tlBellClearOfRightside =
        !tlBellRect ||
        !rightsideRect ||
        rightsideRect.width === 0 ||
        tlBellRect.right <= rightsideRect.left + 1 ||
        tlBellRect.bottom <= rightsideRect.top ||
        tlBellRect.top >= rightsideRect.bottom;

      const ancestorClippings = [
        '#blog-container',
        '#content-inner.layout',
        '.page-main',
        '#guestbook-dashboard',
        '.guestbook-board-container',
      ]
        .filter((s) => q(s))
        .map((s) => `${s}:${getComputedStyle(q(s)).overflowX}`);

      const tlTopSvgPaths = [...document.querySelectorAll('.gd-tl-top-btn svg path')].map((p) => p.getAttribute('d'));
      const footer = q('.gd-topic-footer');
      const footerStyle = getComputedStyle(footer);
      const actionBar = q('#floor-1 .gd-zone4-action-bar');
      const bodyRect = rect('#floor-1 .gd-floor-markdown');

      return {
        overflow: document.documentElement.scrollWidth - innerWidth,
        topbarDeltaX: Math.abs(rect('.gd-topbar').x - mainX),
        backBtnDeltaX: Math.abs(rect('.gd-back-btn').x - mainX),
        leftAxis: Math.max(
          ...['.gd-zone1-tags', '.gd-zone6-topic-map', '.gd-topic-footer', '#floor-1 .gd-avatar-rail'].map((s) =>
            Math.abs(rect(s).x - mainX),
          ),
        ),
        contentAxis: Math.round(textX - mainX),
        ancestorClippings,
        veilBg: getComputedStyle(shell, '::before').backgroundImage,
        veilLeft: parseFloat(getComputedStyle(shell, '::before').left),
        canvasBg: canvasStyle.backgroundColor,
        bodyColor: cs('#floor-1 .gd-floor-markdown').color,
        metaColor: cs('.gd-first-date').color,
        activeColor: cs('.gd-tl-thumb').backgroundColor,
        titleSize: parseFloat(cs('.gd-zone1-title').fontSize),
        bodySize: parseFloat(cs('#floor-1 .gd-floor-markdown').fontSize),
        avatarWidth: rect('#floor-1 .gd-avatar-rail').width,
        asideBg: getComputedStyle(aside).backgroundColor,
        gridGap: gridStyle.columnGap || gridStyle.gap,
        ruleColor: cs('.gd-zone6-topic-map').borderTopColor,
        tlTrackColor: getComputedStyle(q('.gd-tl-rail'), '::before').backgroundColor,
        tlDateColor: cs('.gd-tl-latest').color,
        tlTopSvgPaths,
        tlBellRight: tlBellRect ? Math.round(tlBellRect.right) : null,
        tlBellClearOfRightside,
        rightsideDisplay: rightside ? getComputedStyle(rightside).display : null,
        actionBarRightDelta: Math.abs(actionBar.getBoundingClientRect().right - bodyRect.right),
        footerBorderTop: `${footerStyle.borderTopWidth} ${footerStyle.borderTopColor}`,
        footerButtons: [...footer.querySelectorAll('button')].map((b) => b.textContent.trim()),
      };
    });

    assert.equal(geometry.overflow, 0, `${width}x${height}: ${JSON.stringify(geometry)}`);
    assert.ok(geometry.topbarDeltaX <= 0.5 && geometry.backBtnDeltaX <= 0.5, `${width}: ${JSON.stringify(geometry)}`);
    assert.ok(geometry.leftAxis <= 0.5, `${width}: ${JSON.stringify(geometry)}`);
    assertReadingColors({surface:geometry.canvasBg,body:geometry.bodyColor,metadata:geometry.metaColor,active:geometry.activeColor,track:geometry.tlTrackColor});
    assert.ok(geometry.titleSize > geometry.bodySize * 1.35 && geometry.bodySize >= 17, 'title/body hierarchy');
    assert.ok(geometry.ancestorClippings.every((item) => item.endsWith(':visible')), JSON.stringify(geometry.ancestorClippings));
    assert.notEqual(geometry.canvasBg, 'rgba(0, 0, 0, 0)', 'stable opaque reading canvas');
    assert.equal(geometry.asideBg, 'rgba(0, 0, 0, 0)');
    assert.notEqual(geometry.ruleColor, 'rgba(0, 0, 0, 0)', 'visible section divider');
    assert.notEqual(geometry.tlTrackColor, geometry.activeColor, 'track and active thumb remain distinct');
    assert.deepEqual(rgb(geometry.tlDateColor), rgb(geometry.metaColor), 'consistent metadata token');
    if (width > 768) await expect(page.getByRole('button', {name:'回到主贴顶部', exact:true})).toHaveCount(1);
    else await expect(page.locator('.gd-tl-top-btn')).toHaveAttribute('aria-label','回到主贴顶部');
    assert.ok(geometry.footerBorderTop.startsWith('1px ') && !geometry.footerBorderTop.includes('rgba(0, 0, 0, 0)'), 'footer boundary');
    assert.deepEqual(geometry.footerButtons, ['分享', '书签', '追踪', '回复']);

    if (width > 768) {
      assert.ok(geometry.contentAxis >= geometry.avatarWidth + 12 && geometry.contentAxis <= geometry.avatarWidth + 20, 'avatar/text separation');
      assert.ok(parseFloat(geometry.gridGap)>=24 && parseFloat(geometry.gridGap)<=40, 'reading/timeline spacing');
      assert.ok(geometry.tlBellRight <= width - 8, `Timeline [🔔] clipped at ${width}: ${geometry.tlBellRight}`);
      assert.equal(geometry.tlBellClearOfRightside, true, `Timeline [🔔] overlaps #rightside at ${width}`);
      if (geometry.rightsideDisplay) assert.notEqual(geometry.rightsideDisplay, 'none');
    } else {
      assert.equal(geometry.contentAxis, 0);
      assert.ok(geometry.actionBarRightDelta <= 0.5, JSON.stringify(geometry));
      if (geometry.rightsideDisplay) assert.equal(geometry.rightsideDisplay, 'none');
    }

    if ([1440, 1150, 1024, 390].includes(width)) {
      await shot(`reading-dark-${width}`);
    }
  }

  // Topic Footer interaction checks
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByRole('button',{name:'回到主贴顶部',exact:true}).click();
  await expect.poll(()=>page.evaluate(()=>scrollY)).toBeLessThanOrEqual(2);
  const topicFooter = page.locator('.gd-topic-footer');
  await topicFooter.scrollIntoViewIfNeeded();
  await topicFooter.getByRole('button', { name: '分享链接' }).click();
  await expect(topicFooter.getByRole('button', { name: '分享链接' })).toContainText('已复制');
  await topicFooter.getByRole('button', { name: '书签' }).click();
  await expect(topicFooter.getByRole('button', { name: '已加书签' })).toHaveAttribute('aria-pressed', 'true');
  await topicFooter.getByRole('button', { name: '追踪' }).click();
  await expect(topicFooter.getByRole('button', { name: '追踪中' })).toHaveAttribute('aria-pressed', 'true');
  await topicFooter.getByRole('button', { name: '回复' }).click();
  await expect(page.locator('.gd-reply-textarea')).toBeFocused();

  // Upward Emoji, Boost & Edit/Delete checks
  await op.getByLabel('发送 Boost 短评').click();
  const boostInput = op.getByRole('textbox', { name: 'Boost 短评' });
  await expect(boostInput).toHaveAttribute('maxlength', '16');
  await boostInput.fill('字'.repeat(17));
  assert.equal((await boostInput.inputValue()).length, 16);
  await boostInput.fill('读到这里');
  await op.locator('.gd-boost-inline-submit').click();
  await expect(op.locator('.gd-boost-inline-form')).toHaveCount(0);
  await op.getByRole('button', { name: /还有 \d+ 条 Boost/ }).click();
  await expect(op.locator('.gd-zone3-boost')).toContainText('读到这里');

  const react = op.locator('.gd-agg-emoji-pill');
  await react.click();
  const panel = page.getByRole('dialog', { name: '选择表情' });
  await expect(panel).toBeVisible();
  const a = await react.boundingBox();
  const p = await panel.boundingBox();
  assert.ok(p.y >= 0 && p.y + p.height <= a.y - 5);
  await panel.getByRole('button', { name: '🚀' }).click();
  await expect(react).toHaveAttribute('data-reacted', 'true');

  // 4. Silky pointer drag state machine
  await add('dragtest', '主贴正文：测试丝滑无抖动拖拽状态机。'.repeat(18), { title: '拖拽状态机专项验证' });
  for (let i = 1; i <= 10; i++) {
    await add('drag_' + i, `第 ${i} 条回复正文：验证 PointerCapture 与瞬时滚动同步无回跳。`.repeat(12), {
      parent_id: 'dragtest',
      reply_to_id: 'dragtest',
      created_at: `2026-08-08T10:${String(i).padStart(2, '0')}:00Z`,
    });
  }
  await page.goto(path + 'dragtest');
  await expect(page.locator('#floor-11')).toBeVisible();
  const rail = page.getByRole('slider', { name: '跳转楼层' });
  const dragRailBox = await rail.boundingBox();
  const cx = dragRailBox.x + dragRailBox.width / 2;
  await page.mouse.move(cx, dragRailBox.y + 4);
  await page.mouse.down();
  await expect(page.locator('.gd-tl-track-wrap')).toHaveAttribute('data-dragging', 'true');
  const scrollSamples = [];
  for (const frac of [0.2, 0.45, 0.7, 0.95]) {
    await page.mouse.move(cx, dragRailBox.y + dragRailBox.height * frac, { steps: 3 });
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    scrollSamples.push(await page.evaluate(() => ({
      scrollY: window.scrollY,
      floor: Number(document.querySelector('[role="slider"]').getAttribute('aria-valuenow')),
    })));
  }
  await page.mouse.up();
  await expect(page.locator('.gd-tl-track-wrap')).toHaveAttribute('data-dragging', 'false');
  for (let i = 1; i < scrollSamples.length; i++) {
    assert.ok(scrollSamples[i].scrollY >= scrollSamples[i - 1].scrollY);
    assert.ok(scrollSamples[i].floor >= scrollSamples[i - 1].floor);
  }

  // 5. Light mode full verification (100% transparent snowscape + #0f172a + frost-white controls + mobile #rightside restore)
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(path + welcome);
  await expect(page.locator('#floor-1')).toBeVisible();
  await page.locator('#nav-theme-toggle a').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.evaluate(() => document.querySelectorAll('.snackbar-container').forEach((el) => el.remove()));
  await page.waitForTimeout(300);

  const lightMetrics = await page.evaluate(() => ({
    veilContent: getComputedStyle(document.querySelector('.gd-detail-shell'), '::before').content,
    canvasBg: getComputedStyle(document.querySelector('.gd-reading-canvas')).backgroundColor,
    titleColor: getComputedStyle(document.querySelector('.gd-zone1-title')).color,
    bodyColor: getComputedStyle(document.querySelector('#floor-1 .gd-floor-markdown')).color,
    tlTrackColor: getComputedStyle(document.querySelector('.gd-tl-rail'), '::before').backgroundColor,
    footerReplyBg: getComputedStyle(document.querySelector('.gd-topic-footer-reply-btn')).backgroundColor,
    topbarDeltaX: Math.abs(
      document.querySelector('.gd-topbar').getBoundingClientRect().x -
        document.querySelector('.gd-zone1-title').getBoundingClientRect().x,
    ),
  }));
  assert.notEqual(lightMetrics.veilContent, 'none', 'light paper also blends at its outer edge');
  assertReadingColors({surface:lightMetrics.canvasBg,body:lightMetrics.bodyColor,metadata:lightMetrics.bodyColor,track:lightMetrics.tlTrackColor});
  assert.deepEqual(rgb(lightMetrics.titleColor),rgb(lightMetrics.bodyColor));
  assert.notEqual(lightMetrics.bodyColor, lightMetrics.canvasBg);
  assert.notEqual(lightMetrics.tlTrackColor, lightMetrics.canvasBg);
  assert.notEqual(lightMetrics.footerReplyBg, lightMetrics.canvasBg, 'primary reply remains discernible');
  assert.ok(lightMetrics.topbarDeltaX <= 0.5);
  await shot('welcome-light-1440');

  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(80);
  await shot('welcome-light-390');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
  await page.locator('.gd-back-btn').click();
  await expect(page.locator('.gb-gesture-row').first()).toBeVisible();
  assert.notEqual(
    await page.locator('#rightside').evaluate((el) => getComputedStyle(el).display),
    'none',
    'returning to /guestbook/ on mobile must restore #rightside',
  );

  const baselineWarnings = errors.filter((error) => error.startsWith('Minified React error #418;'));
  assert.deepEqual(
    errors.filter((error) => !baselineWarnings.includes(error)),
    [],
  );
  console.log('ALL GESTURE DETAIL REWRITE & 6-LEVEL CHAIN CHECKS PASSED! Baseline warnings:', baselineWarnings.length);
});
