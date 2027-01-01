import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync, existsSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, resolve, extname, sep } from 'node:path';
import { parse } from 'parse5';
import { chromium } from 'playwright';

const site = resolve(process.argv[2] || 'dist');
const base = process.argv[3] || 'http://127.0.0.1:47833';
const out = resolve(process.argv[4] || '../artifacts/performance-20261231-0834/media');
mkdirSync(out, { recursive: true });
const report = { at: new Date().toISOString(), site, base, htmlFiles: 0, imageReferences: 0, localImages: [], missing: [], remoteImages: [], pages: [], fallbackTests: [] };
const images = new Map(), remotes = new Set();
// This public article explicitly documents one deliberately invalid image.
// Report and exercise it; do not mistake it for an accidental missing asset.
const intentionalFailure = '/media/shijianus/does-not-exist.jpg';
const attr = (node, name) => node.attrs?.find(a => a.name === name)?.value;
function add(src, page) {
  if (!src || /^(data:|blob:|#)/.test(src)) return;
  if (/^https?:\/\//.test(src) || src.startsWith('//')) { remotes.add(src); return; }
  if (!src.startsWith('/') || !/\.(png|jpe?g|webp|avif|gif|svg|ico)(?:[?#]|$)/i.test(src)) return;
  const clean = decodeURIComponent(src.split(/[?#]/)[0]);
  if (!images.has(clean)) images.set(clean, { src: clean, references: 0, examples: [] });
  const record = images.get(clean); record.references++; report.imageReferences++;
  if (record.examples.length < 3) record.examples.push(page);
}
function walk(node, file) {
  if (node.tagName === 'img') {
    for (const key of ['src', 'data-next-cover', 'data-original-src', 'data-fallback-src']) add(attr(node,key), file);
    for (const candidate of (attr(node,'srcset') || '').split(',')) add(candidate.trim().split(/\s+/)[0], file);
  }
  if (node.tagName === 'video') add(attr(node,'poster'),file);
  if (node.tagName === 'link' && attr(node,'as') === 'image') {
    add(attr(node,'href'),file);
    for (const candidate of (attr(node,'imagesrcset') || '').split(',')) add(candidate.trim().split(/\s+/)[0],file);
  }
  for (const match of (attr(node,'style') || '').matchAll(/url\(['"]?([^)'"\s]+)['"]?\)/g)) add(match[1], file);
  node.childNodes?.forEach(child => walk(child,file));
}
function scan(dir) {
  for (const name of readdirSync(dir)) {
    const file = join(dir,name), stat = statSync(file);
    if (stat.isDirectory()) scan(file);
    else if (extname(name) === '.html') { report.htmlFiles++; walk(parse(readFileSync(file,'utf8')),file.slice(site.length).replaceAll(sep,'/')); }
  }
}
scan(site);
for (const item of images.values()) {
  const file = join(site,item.src);
  if (item.src === intentionalFailure) { report.intentionalFailure = item; }
  else if (!existsSync(file) || !statSync(file).isFile() || !statSync(file).size) report.missing.push(item);
  else report.localImages.push({...item,bytes:statSync(file).size});
}
report.remoteImages = [...remotes];
writeFileSync(join(out,'inventory.json'),JSON.stringify(report,null,2));
console.log(JSON.stringify({htmlFiles:report.htmlFiles,references:report.imageReferences,unique:images.size,missing:report.missing}));
assert.equal(report.missing.length,0,'The export contains missing image files');

const channel = process.env.BLOG_BROWSER_CHANNEL || 'chromium';
const browser = await chromium.launch({headless:true,...(channel === 'shell' ? {} : {channel})});
report.browser = { version: browser.version(), channel };
try {
  // Decode every locally referenced image in the browser, beyond HTTP 200.
  const decoder = await browser.newPage();
  await decoder.goto(base + '/__audit/control');
  const decoded = [];
  for (let i=0;i<report.localImages.length;i+=6) {
    decoded.push(...await decoder.evaluate(async urls => Promise.all(urls.map(async src=>{
      const image=new Image(); image.src=src;
      try { await image.decode(); return {src,ok:image.naturalWidth>0,width:image.naturalWidth,height:image.naturalHeight}; }
      catch(e) {return {src,ok:false,error:String(e)}}
    })),report.localImages.slice(i,i+6).map(i=>i.src)));
  }
  await decoder.close(); report.decoded=decoded;
  assert.equal(decoded.filter(i=>!i.ok).length,0,'An image returned data that the browser cannot decode');

  const routes=['/','/page/2/','/posts/readable-geek-interfaces/','/posts/content-formats-and-markup-mastery/','/posts/media-capability-lab/','/archives/','/friends/','/guestbook/','/moments/','/lab/','/about/','/status/'];
  for(const width of [1440,390]) {
    const context=await browser.newContext({viewport:{width,height:900},deviceScaleFactor:width===390?2:1,isMobile:width===390,hasTouch:width===390,locale:'zh-CN'});
    const page=await context.newPage();
    for(const route of routes) {
      const errors=[];const onError=e=>errors.push(e.message);page.on('pageerror',onError);
      const res=await page.goto(base+route,{waitUntil:'load',timeout:45000});
      const bad=[],fallbacks=[];let seen=0;const sources=new Set();
      for(let step=0;step<80;step++) {
        const batch=await page.evaluate(async()=>{
          const visible=[...document.images].filter(i=>{const r=i.getBoundingClientRect();return r.width>0&&r.height>0&&r.top<innerHeight&&r.bottom>0&&i.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})&&!i.closest('#loading-box');});
          await Promise.all(visible.filter(i=>!i.complete||!i.naturalWidth).map(async i=>{
            const until=performance.now()+8000;
            while((!i.complete||!i.naturalWidth)&&performance.now()<until) {
              await Promise.race([i.decode().catch(()=>new Promise(r=>setTimeout(r,60))),new Promise(r=>setTimeout(r,100))]);
            }
          }));
          return {images:visible.map(i=>({src:i.currentSrc||i.src,alt:i.alt,ok:i.complete&&i.naturalWidth>0,fallback:i.dataset.fallbackApplied||null})),y:scrollY,height:document.documentElement.scrollHeight,viewport:innerHeight};
        });
        for(const image of batch.images) {seen++;sources.add(image.src);if(!image.ok)bad.push({...image,y:batch.y});if(image.fallback)fallbacks.push({...image,y:batch.y});}
        if(batch.y+batch.viewport>=batch.height-2)break;
        await page.evaluate(()=>window.scrollTo({top:scrollY+innerHeight*.82,behavior:'instant'}));
        await page.waitForTimeout(100);
      }
      if(route==='/'||route.includes('readable-geek')) {
        await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));await page.waitForTimeout(300);
        await page.screenshot({path:join(out,`${width}-${route==='/'?'home':'article'}-top.png`)});
      }
      const row={width,route,status:res.status(),observations:seen,uniqueVisibleImages:sources.size,bad,fallbacks,errors};
      report.pages.push(row);console.log(JSON.stringify(row));page.off('pageerror',onError);
    }
    await context.close();
  }

  // Explicit fault injection is separate from normal performance/image results.
  const fault=await browser.newPage();await fault.goto(base+'/');
  const requests=[];fault.on('request',r=>{if(r.url().includes('__missing_'))requests.push(r.url());});
  await fault.evaluate(()=>{
    const fixtures=[
      {id:'cover',src:'/__missing_cover.png',fallback:'/media/preview/default-640.webp'},
      {id:'avatar',src:'/__missing_avatar.jpg',alt:'讀者頭像'},
      {id:'chain',src:'/__missing_chain.png',fallback:'/__missing_custom.png'},
      {id:'responsive',src:'/__missing_responsive.png',srcset:'/__missing_small.png 320w, /__missing_large.png 1280w'},
    ];
    for(const data of fixtures){const img=new Image();img.id='audit-'+data.id;img.width=64;img.height=64;img.alt=data.alt||data.id;if(data.fallback)img.dataset.fallbackSrc=data.fallback;if(data.srcset)img.srcset=data.srcset;img.src=data.src;document.body.append(img);}
  });
  await fault.waitForFunction(()=>['cover','avatar','chain','responsive'].every(id=>{const img=document.getElementById('audit-'+id);return img.complete&&img.naturalWidth>0;}),null,{timeout:5000});
  report.fallbackTests=await fault.evaluate(()=>['cover','avatar','chain','responsive'].map(id=>{const i=document.getElementById('audit-'+id);return {id,ok:i.complete&&i.naturalWidth>0,src:i.src.startsWith('data:')?'inline neutral avatar':i.getAttribute('src'),srcset:i.srcset,kind:i.dataset.fallbackKind};}));
  report.faultRequests=requests;
  await fault.waitForTimeout(500);assert(requests.length<=8,'Image fallback generated repeated requests');
  await fault.close();
} finally {
  await browser.close();
  report.passed=report.missing.length===0&&report.decoded?.every(i=>i.ok)&&report.pages.length===24&&report.pages.every(p=>p.status===200&&!p.bad.length&&(!p.fallbacks.length||p.route==='/posts/media-capability-lab/')&&!p.errors.length)&&report.fallbackTests.length===4&&report.fallbackTests.every(t=>t.ok&&!t.srcset);
  writeFileSync(join(out,'acceptance.json'),JSON.stringify(report,null,2));
}
assert(report.passed,'Image acceptance failed; inspect acceptance.json');
console.log(JSON.stringify({passed:report.passed,pages:report.pages.length,decoded:report.decoded.length,visibleImageObservations:report.pages.reduce((n,p)=>n+p.observations,0),fallbackTests:report.fallbackTests}));
