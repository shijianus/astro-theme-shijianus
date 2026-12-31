import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
const base = process.argv[2] || 'http://127.0.0.1:47831';
const out = resolve(process.argv[3] || '../artifacts/performance-20261231-0834/isolation');
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ headless: true });
const results = [];
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Performance.enable');
  for (const route of ['/', '/posts/readable-geek-interfaces/']) {
    for (const variant of ['default', 'limited', 'no-blur', 'clean', 'default']) {
      await page.goto(base + route, { waitUntil: 'load' });
      await page.waitForTimeout(2200);
      await page.evaluate(variant => {
        if (variant === 'limited') document.documentElement.dataset.motionBudget = 'limited';
        if (variant === 'clean') document.documentElement.dataset.background = 'clean';
        if (variant === 'no-blur') {
          const style = document.createElement('style');
          style.textContent = '#page-header #nav,.recent-post-item,.card-widget,.profile-card,.categoryButton,.shijianus-music-pocket__toggle,#footer-bar,#post,.post-hero__inner {backdrop-filter:none!important;-webkit-backdrop-filter:none!important}';
          document.head.append(style);
        }
        window.__isolation = [];
        new PerformanceObserver(l => window.__isolation.push(...l.getEntries().map(e => ({start:e.startTime,duration:e.duration,blocking:e.blockingDuration,scripts:e.scripts.map(s=>({src:s.sourceURL,name:s.sourceFunctionName,duration:s.duration,layout:s.forcedStyleAndLayoutDuration}))})))).observe({type:'long-animation-frame'});
      }, variant);
      await page.waitForTimeout(700);
      const before = Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(e=>[e.name,e.value]));
      const metrics = await page.evaluate(async () => {
        const gaps=[]; const frame=()=>new Promise(r=>requestAnimationFrame(r));
        const distance=Math.min(1800,document.documentElement.scrollHeight-innerHeight);
        let prev=await frame(); const start=prev;
        for(let i=1;i<=150;i++) { window.scrollTo({top:distance*(1-Math.abs(i/75-1)),behavior:'instant'});const t=await frame();gaps.push(t-prev);prev=t; }
        const sorted=[...gaps].sort((a,b)=>a-b);
        const root=document.documentElement;
        return {fps:1000*gaps.length/(prev-start),p95:sorted[Math.ceil(sorted.length*.95)-1],max:sorted.at(-1),gaps,budget:root.dataset.motionBudget,background:root.dataset.background,loaf:window.__isolation,animations:document.getAnimations().map(a=>({target:a.effect?.target?.className,name:a.animationName,state:a.playState}))};
      });
      const after = Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(e=>[e.name,e.value]));
      const work = Object.fromEntries(['TaskDuration','ScriptDuration','LayoutDuration','RecalcStyleDuration','LayoutCount','RecalcStyleCount'].map(n=>[n,after[n]-before[n]]));
      const row={route,variant,metrics,work};results.push(row);
      console.log(JSON.stringify({route,variant,fps:metrics.fps,p95:metrics.p95,max:metrics.max,budget:metrics.budget,background:metrics.background,work,heavy:metrics.loaf.flatMap(l=>l.scripts).sort((a,b)=>b.duration-a.duration).slice(0,3)}));
    }
  }
} finally {await browser.close();writeFileSync(join(out,'results.json'),JSON.stringify(results,null,2));}
