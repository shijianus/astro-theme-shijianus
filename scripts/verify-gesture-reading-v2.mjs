import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { expect } from '@playwright/test';
import { withGuestbook } from './guestbook-test-server.mjs';
import { assertReadingColors, readReadingColors } from './gesture-reading-contracts.mjs';

const phase = process.env.GESTURE_PHASE || 'after';
const out = `reports/gesture-reading-v2/${phase}`;
await mkdir(out, { recursive: true });
const source = JSON.parse(await readFile('reports/gesture-reading-v2/baseline/welcome-source.json', 'utf8'));
const result = { phase, head: process.env.GESTURE_SOURCE_HEAD || execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
  environment: { node: process.version, platform: process.platform, database: 'ephemeral Miniflare D1; no production binding', dpr: 1 },
  source: 'Frozen public GET trackView=0 snapshot + explicitly local Markdown/short fixtures', captures: [], checks: [], errors: [] };

await withGuestbook(async ({ db, page, ctx, base, add, errors }) => {
  result.environment.browser = page.context().browser().version();
  await page.addInitScript(() => {
    localStorage.setItem('shijianus-theme', 'dark');
    localStorage.setItem('shijianus-background', 'universe');
    localStorage.setItem('shijianus-background-source', 'auto');
  });
  await ctx.route('**/api/gestures?*', route => {
    const url = new URL(route.request().url()); url.searchParams.set('trackView', '0');
    return route.continue({ url: url.href });
  });
  await ctx.route('**/v2-fixture-tall.svg',route=>route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="800" height="2400" viewBox="0 0 800 2400"><defs><linearGradient id="g" x2="0" y2="1"><stop stop-color="#dce5f3"/><stop offset="1" stop-color="#94a6c4"/></linearGradient></defs><path fill="url(#g)" d="M0 0h800v2400H0z"/><text x="60" y="120" fill="#202938" font-size="40">LOCAL IMAGE FIXTURE · 800 × 2400</text></svg>'}));
  for (const n of [source.gesture, ...source.subGestures]) {
    await add(n.id, n.message, { title: n.title, tags: JSON.stringify(n.tags), parent_id: n.parentId,
      reply_to_id: n.replyToId, quote_id: n.quoteId, quote_source: n.quote ? JSON.stringify(n.quote) : null,
      author_id: n.authorId, author_name: n.authorName, author_avatar: n.authorAvatar, author_role: n.authorRole,
      likes_count: n.likesCount, reactions: JSON.stringify(n.reactions), status: n.status,
      views_count: n.viewsCount, edit_count: n.editCount, created_at: n.createdAt, updated_at: n.updatedAt });
  }
  for (const boosts of Object.values(source.boostsByGestureId)) for (const b of boosts) {
    await db.prepare('INSERT INTO boosts(id,gesture_id,user_id,author_name,author_avatar,content,created_at) VALUES (?,?,?,?,?,?,?)')
      .bind(b.id,b.gestureId,b.userId,b.authorName,b.authorAvatar||'',b.content,b.createdAt).run();
  }
  const markdown = ['中文与 English 混排，让讨论回到内容本身。保留每一个想法，也让下一位读者容易找到上下文。',
    '## 从一个可复现的问题开始', '记录环境、观察现象，再分享推断。段落之间留出呼吸的空间，阅读就能自然延续。',
    '- 保留 Markdown 与原生身份\n- 代码和表格各自滚动\n  - 多层列表\n\n1. 先读正文\n2. 再展开上下文',
    '> 引用是讨论的起点。\n>\n> > 第二层引用也应保留清楚的关系。',
    '行内代码 `const reading = true`，行内公式 $a^2+b^2=c^2$，Emoji 🌌✨ 与 Unicode ∑。',
    '```typescript\nconst message = "' + 'long-code-'.repeat(24) + '";\nconsole.log(message);\n```',
    '| 配置 | 行为 | 备注 |\n| --- | --- | --- |\n| 阅读表面 | 稳定 | '+ 'wide-table-'.repeat(20) +' |',
    '$$\n\\sum_{i=1}^{n} i = \\frac{n(n+1)}{2}\n$$',
    'https://example.com/' + 'long-url-'.repeat(45),
    '![本地长图测试](/v2-fixture-tall.svg)',
    ...Array.from({length:7},(_,i)=>`### 记录 ${i+1}\n\n技术讨论的价值在于细节与真实经验。把现象和推断分开，再把结论交给下一位读者验证。`)].join('\n\n');
  await add('v2_markdown', markdown, {title:'从 Markdown 到边缘接口：一次完整的阅读与调试记录',author_name:'本地测试 · 青禾',tag:'tech'});
  await add('v2_short','今晚读到的一句话，刚好想与你分享。',{title:'留下一点今日的灵感 ✨',author_name:'本地测试 · 南山'});
  for(let i=2;i<=22;i++) await add('v2_reply_'+i, i===2?'给每一条记录留一个回到原文的位置。':'第 '+i+' 条本地回归内容。\n\n让回复按时间自然排列，按需查看关联上下文。',{
    parent_id:'v2_markdown',reply_to_id:i===5?'v2_reply_2':'v2_markdown',author_name:'本地读者 '+i,
    created_at:`2026-08-09T09:${String(i).padStart(2,'0')}:00Z`,likes_count:i===5?5:0});
  for(let i=0;i<9;i++) await db.prepare('INSERT INTO boosts(id,gesture_id,user_id,author_name,author_avatar,content,created_at) VALUES (?,?,?,?,?,?,?)')
    .bind('v2_boost_'+i,'v2_markdown','local_'+i,'本地读者 '+i,'','记下这个想法 '+i,'2026-08-09T10:00:00Z').run();

  const settle = async () => { await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(180); };
  const open = async id => { await page.goto(base+'/guestbook/#gesture-'+id); await expect(page.locator('[data-detail-loaded]')).toBeVisible(); await settle(); };
  const theme = async mode => { await page.evaluate(mode => {
    const background=mode==='dark'?'universe':'snow';
    document.documentElement.dataset.theme=mode; localStorage.setItem('shijianus-theme',mode);
    document.documentElement.dataset.background=background; localStorage.setItem('shijianus-background',background);
    window.dispatchEvent(new CustomEvent('shijianus:themechange',{detail:mode}));
    window.dispatchEvent(new CustomEvent('shijianus:backgroundchange',{detail:background}));
  },mode); await settle(); };
  const shot = async (name) => {
    await settle();
    const metrics = await page.evaluate(() => {
      const selectors=['.gd-zone1-title','.gd-author-name','#floor-1 .gd-floor-markdown','.gd-reading-canvas','.gd-detail-shell','.gd-timeline-aside','.gd-zone4-action-bar','.gd-popover-panel'];
      const styles = Object.fromEntries(selectors.map(s=>{const el=document.querySelector(s);if(!el)return[s,null];const c=getComputedStyle(el);const r=el.getBoundingClientRect();return[s,{x:r.x,y:r.y,width:r.width,height:r.height,fontSize:c.fontSize,lineHeight:c.lineHeight,color:c.color,background:c.backgroundColor,top:c.top,position:c.position}];}));
      return {viewport:{width:innerWidth,height:innerHeight},dpr:devicePixelRatio,theme:document.documentElement.dataset.theme,background:document.documentElement.dataset.background,overflow:document.documentElement.scrollWidth-innerWidth,scrollY,styles};
    });
    const colors = metrics.styles['.gd-reading-canvas'] ? await page.evaluate(readReadingColors) : null;
    Object.assign(metrics, { colors });
    await page.screenshot({path:`${out}/${name}.png`,animations:'disabled'});
    result.captures.push({file:`${name}.png`,...metrics});
    if(phase==='after') {
      assert.equal(metrics.overflow,0,`page overflow: ${name}`);
      if(metrics.colors) {
        assertReadingColors(metrics.colors);
        assert.ok(parseFloat(metrics.styles['.gd-zone1-title'].fontSize) >= parseFloat(metrics.styles['#floor-1 .gd-floor-markdown'].fontSize)*1.35);
      }
    }
  };
  if(process.env.GESTURE_SERVE==='1') {
    const url=base+'/guestbook/#gesture-pinned_welcome_official';
    await open('pinned_welcome_official');
    // The HTTP server and its database are independent of the smoke-test browser.
    await ctx.browser().close();
    console.log('LOCAL_REVIEW_URL='+url);
    await new Promise(resolve=>process.once('SIGINT',resolve));
    return;
  }
  await open('pinned_welcome_official');
  for(const mode of ['dark','light']) {
    await theme(mode);
    for(const [width,height] of [[360,800],[390,844],[430,932],[768,1024],[1024,768],[1280,800],[1440,900],[1920,1080]]) {
      await page.setViewportSize({width,height}); await page.evaluate(()=>scrollTo({top:0,behavior:'instant'}));
      await shot(`welcome-${mode}-${width}`);
    }
  }
  await page.setViewportSize({width:1440,height:900}); await theme('dark');
  await open('v2_short'); await shot('short-dark-1440');
  await open('v2_markdown'); await shot('markdown-dark-1440');
  await page.locator('#floor-1 pre').evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'})); await shot('markdown-code-dark-1440');
  const image=page.locator('#floor-1 img[alt="本地长图测试"]');
  await expect.poll(()=>image.evaluate(el=>el.naturalHeight)).toBe(2400);
  await image.scrollIntoViewIfNeeded(); await shot('markdown-image-dark-1440');
  await page.locator('#floor-5 .gd-reply-target-pill').click();
  await page.locator('#floor-5 .gd-reply-context.is-parent').evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'})); await shot('parent-expanded-dark-1440');
  await page.locator('#floor-5 [aria-label="收起关联楼层"]').click();
  await page.locator('#floor-2 .gd-direct-replies-btn').click();
  await page.locator('#floor-2 .gd-reply-context.is-children').evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'})); await shot('children-expanded-dark-1440');
  await page.locator('#floor-1 [aria-label="Pulse"]').click(); await shot('emoji-dark-1440');
  await page.keyboard.press('Escape');
  await page.locator('#floor-1 [aria-label="发布到主帖"]').click();
  await page.locator('.gd-reply-textarea').fill('本地草稿'); await shot('boost-draft-dark-1440');
  await page.getByTitle('关闭并保留草稿').click();
  if(await page.locator('#floor-1 .gd-boost-more').count()) await page.locator('#floor-1 .gd-boost-more').click();
  await shot('boost-expanded-dark-1440');
  await page.locator('.gd-summary-toggle').click();
  await page.locator('.gd-digest').evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'})); await shot('digest-dark-1440');
  await page.getByRole('button',{name:'只看热门 Gesture',exact:true}).click();
  await page.locator('.gd-reading-canvas > .is-sub-floor').first().evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'})); await shot('hot-dark-1440');
  await page.getByRole('button',{name:'查看全部 Gesture',exact:true}).click();
  const rail=page.locator('.gd-timeline-aside .gd-tl-rail'); await rail.scrollIntoViewIfNeeded();
  const box=await rail.boundingBox(); await page.mouse.move(box.x+10,box.y+5); await page.mouse.down(); await page.mouse.move(box.x+10,box.y+box.height*.6,{steps:6}); await page.mouse.up(); await shot('timeline-jump-dark-1440');
  await theme('light'); await page.locator('#floor-1 [aria-label="Pulse"]').click(); await shot('emoji-light-1440'); await page.keyboard.press('Escape');
  await page.setViewportSize({width:390,height:844}); await open('v2_markdown');
  await page.locator('#floor-2 [aria-label="发布到该楼层"]').click(); await page.locator('.gd-reply-textarea').fill('本地手机回复草稿，切换预览后应保留。'); await shot('composer-light-390');
  await page.getByTitle('预览', {exact:true}).click();
  await expect(page.locator('.gd-reply-preview')).toContainText('本地手机回复草稿');
  await page.getByTitle('关闭并保留草稿').click();
  await page.locator('.gd-mobile-tl-pill').click(); await shot('timeline-sheet-light-390'); await page.getByRole('button',{name:'关闭楼层导航'}).click();
  await page.locator('.gd-back-btn').click(); await expect(page.locator('.gb-gesture-row').first()).toBeVisible();
  await expect.poll(()=>page.evaluate(()=>scrollY)).toBeLessThanOrEqual(2); await shot('list-return-light-390');
  result.checks.push('16 welcome theme/viewport captures; Markdown, short, parent/children, Emoji, Boost draft, digest, hot, drag, mobile composer/drawer/list captured');
  result.errors=errors;
  result.knownBaselineHydration=errors.filter(e=>e.startsWith('Minified React error #418;'));
  assert.deepEqual(errors.filter(e=>!e.startsWith('Minified React error #418;')),[]);
});
if(process.env.GESTURE_SERVE!=='1') await writeFile(`${out}/evidence.json`,JSON.stringify(result,null,2)+'\n');
console.log(JSON.stringify({phase,captures:result.captures.length,knownBaselineHydration:result.knownBaselineHydration?.length,head:result.head}));
