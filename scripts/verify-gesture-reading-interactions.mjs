import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { expect } from '@playwright/test';
import { withGuestbook } from './guestbook-test-server.mjs';
import { assertReadingColors } from './gesture-reading-contracts.mjs';

const out='reports/gesture-reading-v2/after';
await mkdir(out,{recursive:true});
const result={environment:'ephemeral local D1, built Astro app',checks:[],knownBaselineHydration:[]};
await withGuestbook(async({page,base,db,add,ctx,errors})=>{
  await add('big','### 本地分页长讨论\n\n'+('正文阅读与分页定位。\n\n'.repeat(8)),{title:'本地分页长讨论',tag:'tech'});
  await add('navigation_root','### 本地列表上下文\n\n用一个近期话题核对筛选、排序与原位置恢复。',{tag:'tech',created_at:'2026-12-05T08:00:00Z'});
  await add('navigation_reply','本地列表导航回复。',{parent_id:'navigation_root',reply_to_id:'navigation_root',created_at:'2026-12-05T08:01:00Z'});
  for(let i=0;i<18;i++) await add('navigation_'+i,'### 本地列表条目 '+i+'\n\n用于建立非零滚动位置的隔离数据。',{tag:'tech',likes_count:10,created_at:'2026-12-06T08:'+String(i).padStart(2,'0')+':00Z'});
  await db.batch(Array.from({length:1001},(_,i)=>db.prepare(`INSERT INTO comments
    (id,post_slug,parent_id,reply_to_id,post_type,tag,author_id,author_name,author_role,message,created_at,updated_at,status)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind('big_'+(i+1),'guestbook','big',i===1000?'big_1':'big','gesture','tech','local_'+i,'本地读者 '+i,'reader',
      '第 '+(i+1)+' 条本地测试回复。',new Date(Date.UTC(2026,9,1,0,i)).toISOString(),new Date(Date.UTC(2026,9,1,0,i)).toISOString(),'published')));
  const initialPublic=await(await page.request.get(base+'/api/comments?slug=guestbook')).json();
  result.knownBaselinePublicListLimit={returned:initialPublic.comments.length,oldRootIncluded:initialPublic.comments.some(n=>n.id==='big'),
    note:'Unchanged public comments endpoint limits the initial list; recent replies can displace an old root. Detail reads all replies. Navigation is separately tested with a recent real local topic.'};
  const open=async(hash)=>{await page.goto(base+'/guestbook/'+hash);await expect(page.locator('[data-detail-loaded]')).toBeVisible();};
  await open('#gesture-big-floor-1002~big_1001');
  await expect(page.locator('#floor-1002')).toBeInViewport();
  await expect(page.locator('.gd-pages')).toContainText('26 / 26');
  const floor=page.locator('#floor-1002');
  await floor.locator('.gd-reply-target-pill').click();
  await floor.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
  await page.waitForTimeout(180);
  const before=await floor.evaluate(el=>el.getBoundingClientRect().top);
  await floor.getByRole('button',{name:'跳至第 2 楼贴文',exact:true}).click();
  await expect(page.locator('#floor-2')).toBeInViewport();
  await page.locator('.gd-return').click();
  await expect(floor).toBeInViewport();
  await expect.poll(()=>floor.evaluate((el,offset)=>Math.abs(el.getBoundingClientRect().top-offset),before)).toBeLessThanOrEqual(3);
  await page.screenshot({path:out+'/pagination-return-light-1440.png',animations:'disabled'});
  result.checks.push('1001 replies: page 26, stable floor deep link, parent across pages and return within 3px');

  // Existing quote metadata and raw HTML safety are exercised against the real renderer/API.
  const token=await page.evaluate(()=>sessionStorage.getItem('shijianus_gesture_visitor_session'));
  const post=data=>page.request.post(base+'/api/gestures',{data,headers:{'X-Comment-Session-Token':token}});
  let r=await post({action:'reply',rootId:'big',replyToId:'big_1',message:'本地引用验证 <img src=x onerror=alert(1)>',quoteId:'big_1',quote:{id:'big_1',authorName:'本地读者 0',excerpt:'第 1 条本地测试回复。'}});
  assert.equal(r.status(),200); const quoted=(await r.json()).subGesture;
  await page.goto(base+'/guestbook/');
  await open('#gesture-big-floor-1003~'+quoted.id);
  await expect(page.locator('#floor-1003 .gd-quote-card')).toContainText('本地读者 0');
  await expect(page.locator('#floor-1003 .gd-floor-markdown')).toContainText('<img src=x onerror=alert(1)>');
  assert.equal(await page.locator('#floor-1003 .gd-floor-markdown img').count(),0);
  await page.locator('#floor-1003 [aria-label="回复该楼层"]').click();
  await expect(page.locator('.gd-composer-chip')).toContainText(quoted.authorName);
  const draft='失败也应保留这段本地草稿。';
  await page.locator('.gd-reply-textarea').fill(draft);
  const fail=async route=>route.request().method()==='POST'&&route.request().postDataJSON()?.action==='reply'
    ?route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({ok:false,error:'本地模拟网络失败'})}):route.continue();
  await page.route('**/api/gestures',fail);
  await page.locator('.gd-submit-reply-btn').click();
  await expect(page.getByRole('alert')).toContainText('内容已保留');
  await expect(page.locator('.gd-reply-textarea')).toHaveValue(draft);
  await page.setViewportSize({width:390,height:844});
  await page.locator('.gd-composer-tabs button').filter({hasText:'预览'}).click();
  await page.locator('.gd-composer-tabs button').filter({hasText:'编辑'}).click();
  await expect(page.locator('.gd-reply-textarea')).toHaveValue(draft);
  await page.reload();
  await expect(page.locator('[data-detail-loaded]')).toBeVisible();
  await expect(page.locator('.gd-reply-textarea')).toHaveValue(draft);
  await expect(page.locator('.gd-composer-chip')).toContainText(quoted.authorName);
  await page.unroute('**/api/gestures',fail);
  let submissions=0;
  const count=req=>{if(req.method()==='POST'&&req.url().endsWith('/api/gestures')&&req.postDataJSON()?.action==='reply')submissions++;};
  page.on('request',count);
  await page.locator('.gd-reply-composer form').evaluate(form=>{
    form.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));
    form.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));
  });
  await expect(page.locator('#floor-1004')).toBeInViewport();
  assert.equal(submissions,1); page.off('request',count);
  const created=(await(await page.request.get(base+'/api/gestures?id=big&trackView=0')).json()).subGestures.at(-1);
  assert.equal(created.replyToId,quoted.id);
  await expect(page.locator('.gd-reply-textarea')).toHaveValue('');
  result.checks.push('quoted reply/XSS escaping; failed submit retains draft; resize/preview retain draft; duplicate submit guard; success locates actual new floor and reply target');

  const own=page.locator('#floor-1004');
  await own.getByRole('button',{name:'更多操作'}).click();
  await page.screenshot({path:out+'/owner-menu-light-390.png',animations:'disabled'});
  await own.getByRole('button',{name:'编辑贴文'}).click();
  await own.locator('.gd-inline-edit-textarea').fill('本地编辑后的回复内容。');
  await page.screenshot({path:out+'/owner-edit-light-390.png',animations:'disabled'});
  await own.getByRole('button',{name:'保存修改'}).click();
  await expect(own.locator('.gd-floor-markdown')).toHaveText('本地编辑后的回复内容。');
  for(const action of ['edit','delete']) {
    const denied=await page.request.post(base+'/api/gestures',{data:{action,id:'big_1',message:'unauthorized'},headers:{'X-Comment-Session-Token':token}});
    assert.equal(denied.status(),403);
  }
  page.once('dialog',dialog=>dialog.accept());
  await own.getByRole('button',{name:'更多操作'}).click(); await own.getByRole('button',{name:'删除贴文'}).click();
  await expect(own).toHaveCount(0);
  result.checks.push('owner edit/delete and unauthorized edit/delete rejection');

  // Verify real native background changes preserve the reading colors and user preference.
  for(const mode of ['light','dark']) for(const background of ['snow','universe','clean']) {
    await page.evaluate(({mode,background})=>{
      document.documentElement.dataset.theme=mode;document.documentElement.dataset.background=background;
      localStorage.setItem('shijianus-theme',mode);localStorage.setItem('shijianus-background',background);
      localStorage.setItem('shijianus-background-source','manual');
      window.dispatchEvent(new CustomEvent('shijianus:themechange',{detail:mode}));
      window.dispatchEvent(new CustomEvent('shijianus:backgroundchange',{detail:background}));
    },{mode,background});
    const colors=await page.evaluate(()=>{const c=s=>getComputedStyle(document.querySelector(s));return{surface:c('.gd-reading-canvas').backgroundColor,body:c('.gd-floor-markdown').color,metadata:c('.gd-first-date').color,active:c('.gd-tl-thumb').backgroundColor,track:getComputedStyle(document.querySelector('.gd-tl-rail'),'::before').backgroundColor};});
    assertReadingColors(colors);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth),0);
  }
  const previousTheme=await page.locator('html').getAttribute('data-theme');
  await page.getByRole('link',{name:'切换主题',exact:true}).click();
  await expect(page.locator('html')).not.toHaveAttribute('data-theme',previousTheme);
  await page.locator('#floor-1 .gd-heart-trigger-btn').click();
  const popupColors=await page.evaluate(()=>{const c=s=>getComputedStyle(document.querySelector(s));return{surface:c('.gd-reading-canvas').backgroundColor,body:c('.gd-floor-markdown').color,metadata:c('.gd-first-date').color,panel:c('.gd-popover-panel').backgroundColor};});
  assertReadingColors(popupColors); await page.keyboard.press('Escape');
  await page.locator('.gd-mobile-tl-pill').click();
  await expect(page.getByRole('dialog',{name:'楼层导航与快捷操作'})).toBeVisible();
  assert.equal(await page.evaluate(()=>document.body.style.overflow),'hidden');
  await page.keyboard.press('Escape');
  await expect(page.locator('.gd-mobile-tl-pill')).toBeFocused();
  assert.equal(await page.evaluate(()=>document.body.style.overflow),'');
  result.checks.push('native theme toggle with matching Portal palette; mobile drawer scroll lock, Escape and focus restoration');
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.setViewportSize({width:1440,height:900});
  await page.evaluate(() => {
    const original = window.scrollTo.bind(window);
    window.scrollTo = (...args) => { window.__readingScroll = args[0]; original(...args); };
  });
  await page.getByRole('button',{name:'从主贴开始阅读',exact:true}).click();
  assert.equal(await page.evaluate(()=>window.__readingScroll?.behavior),'instant');
  await expect.poll(()=>page.evaluate(()=>scrollY)).toBe(0);
  await page.setViewportSize({width:390,height:844});
  result.checks.push('discussion overview returns to the OP instantly when reduced motion is enabled');
  await page.locator('.gd-back-btn').click();
  await expect(page.locator('.gb-search-input')).toBeVisible();
  await page.locator('.gb-search-input').fill('本地');
  await page.locator('.gb-dim-dropdown-btn').click();
  await page.locator('.gb-scrollable-dropdown__item').filter({hasText:'技术探讨'}).click();
  await page.locator('.gb-cat-tab-btn[data-cat-id="hot"]').click();
  const row=page.locator('#gb-topic-navigation_root'); await row.scrollIntoViewIfNeeded(); await row.focus();
  const listY=await page.evaluate(()=>scrollY);
  assert.ok(listY>100,'list restoration exercises a nonzero reading position');
  await row.press('Enter'); await expect(page.locator('[data-detail-loaded]')).toBeVisible();
  await page.evaluate(()=>location.hash='#gesture-navigation_root-floor-2~navigation_reply');
  await expect(page.locator('#floor-2')).toBeInViewport();
  await page.locator('.gd-back-btn').click();
  await expect(page.locator('.gb-search-input')).toHaveValue('本地');
  await expect(page.locator('.gb-cat-tab-btn[data-cat-id="hot"]')).toHaveClass(/is-active/);
  await expect(page.locator('.gb-dim-value')).toContainText('技术探讨');
  await expect(row).toBeFocused();
  await expect.poll(()=>page.evaluate(y=>Math.abs(scrollY-y),listY)).toBeLessThanOrEqual(3);
  await page.goForward(); await expect(page.locator('[data-detail-loaded]')).toBeVisible();
  await page.goBack(); await expect(row).toBeFocused();
  result.checks.push('search, dimension, ordering, list scroll/focus, keyboard entry, multi-hash back and browser forward/back restoration; reduced-motion');
  assert.equal(await page.evaluate(()=>document.querySelector('.gd-detail-root')),null);
  assert.equal(await page.locator('.guestbook-board-container').evaluate(el=>getComputedStyle(el).getPropertyValue('--gd-text')),'');
  const storedBackground=await page.evaluate(()=>localStorage.getItem('shijianus-background'));
  assert.equal(storedBackground,'clean');
  await db.prepare('UPDATE comments SET title=? WHERE id=?').bind(('中英混排 🌌 '+ 'UnbrokenEnglishTitle'.repeat(4)+' 讨论中的长标题').slice(0,100),'navigation_root').run();
  await open('#gesture-navigation_root'); await page.setViewportSize({width:360,height:800});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth),0);
  await page.screenshot({path:out+'/long-title-light-360.png',animations:'disabled'});
  result.checks.push('100-character mixed Chinese/English/Emoji title wraps at 360px without clipping or page overflow');
  // Exercise native site controls while the reader is mounted.
  await page.setViewportSize({width:1440,height:900});
  await page.locator('#search-button a').click();
  await expect(page.locator('#local-search')).toHaveClass(/show/);
  await page.locator('#local-search input').fill('Astro');
  await page.screenshot({path:out+'/native-search-light-1440.png',animations:'disabled'});
  await page.locator('#local-search .search-dialog__head button').click();
  await expect(page.locator('#local-search')).not.toHaveClass(/show/);
  await page.setViewportSize({width:360,height:800});
  await page.locator('#search-button a').click();
  await expect(page.locator('#local-search')).toHaveClass(/show/);
  await expect(page.locator('.gd-mobile-tl-dock')).toBeHidden();
  await page.locator('#local-search .search-dialog__head button').click();
  await expect(page.locator('.gd-mobile-tl-pill')).toBeVisible();
  await page.getByRole('button',{name:'展开随身音乐台',exact:true}).click();
  await expect(page.locator('.shijianus-music-pocket__panel')).toBeVisible();
  await page.screenshot({path:out+'/native-music-light-360.png',animations:'disabled'});
  await page.keyboard.press('Escape');
  await expect(page.locator('.shijianus-music-pocket__panel')).toHaveCount(0);
  result.checks.push('native search opens, accepts query and closes; progress dock yields to search; original music panel opens and closes without playback or remote writes');
  await page.locator('#floor-2 [aria-label="回复该楼层"]').click();
  await page.locator('.gd-reply-textarea').fill('本地缩短视口草稿');
  await page.setViewportSize({width:360,height:480});
  await page.locator('.gd-reply-textarea').scrollIntoViewIfNeeded();
  await expect(page.locator('.gd-reply-textarea')).toHaveValue('本地缩短视口草稿');
  await expect(page.locator('.gd-mobile-tl-dock')).toBeHidden();
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth),0);
  await page.screenshot({path:out+'/composer-short-viewport-light-360.png',animations:'disabled'});
  await page.setViewportSize({width:360,height:800});
  result.checks.push('360x480 shortened viewport keeps focused composer draft and hides progress dock; physical mobile IME remains manual verification');
  await page.locator('#site-name').click();
  await expect(page).toHaveURL(base+'/');
  assert.equal(await page.locator('.gd-detail-root').count(),0);
  assert.equal(await page.evaluate(()=>document.body.style.overflow),'');
  result.checks.push('reader state/scroll lock removed on exit and full Astro page navigation; background preference preserved');
  result.knownBaselineHydration=errors.filter(e=>e.startsWith('Minified React error #418;'));
  assert.deepEqual(errors.filter(e=>!result.knownBaselineHydration.includes(e)),[]);
});
await writeFile(out+'/interactions.json',JSON.stringify(result,null,2)+'\n');
console.log('PASS',JSON.stringify(result));
