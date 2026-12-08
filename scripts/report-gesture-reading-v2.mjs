import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, writeFile, readdir, mkdir } from 'node:fs/promises';
import sharp from 'sharp';

// Produces review aids from real browser PNGs. Original screenshots are never edited.
const root = 'reports/gesture-reading-v2';
const before = JSON.parse(await readFile(`${root}/baseline/evidence.json`, 'utf8'));
const after = JSON.parse(await readFile(`${root}/after/evidence.json`, 'utf8'));
const digest = data => createHash('sha256').update(data).digest('hex');
const escape = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;');
await mkdir(`${root}/comparison`, { recursive: true });
assert.equal(before.environment.browser, after.environment.browser);
assert.equal(before.environment.dpr, after.environment.dpr);
assert.equal(before.source, after.source);
assert.equal(before.captures.length, after.captures.length);
const pairs = [];
for (const next of after.captures) {
  const previous = before.captures.find(item => item.file === next.file);
  assert.ok(previous, `Missing BEFORE ${next.file}`);
  for (const property of ['viewport', 'dpr', 'theme', 'background']) {
    assert.deepEqual(previous[property], next[property], `${property}: ${next.file}`);
  }
  const images = {};
  for (const phase of ['baseline', 'after']) {
    const bytes = await readFile(`${root}/${phase}/${next.file}`);
    const meta = await sharp(bytes).metadata();
    assert.equal(meta.width, next.viewport.width * next.dpr);
    assert.equal(meta.height, next.viewport.height * next.dpr);
    images[phase] = { path: `${phase}/${next.file}`, sha256: digest(bytes), bytes: bytes.length };
  }
  pairs.push({ file: next.file, viewport: next.viewport, dpr: next.dpr, theme: next.theme,
    background: next.background, beforeScrollY: previous.scrollY, afterScrollY: next.scrollY, images });
}
const manifest = { baselineHead: before.head, afterSourceHead: after.head,
  browser: after.environment.browser, sourceSnapshotSha256: digest(await readFile(`${root}/baseline/welcome-source.json`)),
  content: after.source, capturePolicy: 'Original full viewport PNGs, DPR 1, browser zoom 100%. Same fixture input and viewport per pair. Content anchors are centered for expanded contexts; document scrollY naturally differs with the new layout. Native particle animation is not pixel-synchronized.',
  pairs };
await writeFile(`${root}/comparison/pairs.json`, JSON.stringify(manifest, null, 2) + '\n');

// Original-resolution, equal-scale side-by-side comparisons for the review entry points.
for (const name of ['welcome-dark-1440', 'welcome-light-1440', 'welcome-dark-390', 'welcome-light-390']) {
  const pair = pairs.find(item => item.file === `${name}.png`);
  const { width, height } = pair.viewport;
  const heading = Buffer.from(`<svg width="${width * 2}" height="32"><rect width="100%" height="100%" fill="#111827"/><g fill="white" font-size="16" font-family="sans-serif"><text x="12" y="22">BEFORE · ${before.head.slice(0, 7)}</text><text x="${width + 12}" y="22">AFTER · ${after.head.slice(0, 7)}</text></g></svg>`);
  await sharp({ create: { width: width * 2, height: height + 32, channels: 3, background: '#111827' } })
    .composite([{ input: heading, top: 0, left: 0 },
      { input: `${root}/baseline/${pair.file}`, left: 0, top: 32 },
      { input: `${root}/after/${pair.file}`, left: width, top: 32 }])
    .png().toFile(`${root}/comparison/${name}.png`);
}

// Explicitly labelled scaled sheets for inspecting the complete evidence set.
async function sheets(phase, files, prefix) {
  const tileWidth = 720, tileHeight = 520, columns = 2;
  for (let start = 0; start < files.length; start += 4) {
    const group = files.slice(start, start + 4);
    const composite = [];
    for (let index = 0; index < group.length; index++) {
      const file = group[index];
      const x = index % columns * tileWidth, y = Math.floor(index / columns) * tileHeight;
      const thumbnail = await sharp(`${root}/${phase}/${file}`).resize(tileWidth, tileHeight - 32, { fit: 'contain', background: '#d9dee7' }).png().toBuffer();
      const caption = Buffer.from(`<svg width="${tileWidth}" height="32"><rect width="100%" height="100%" fill="#111827"/><text x="10" y="22" fill="white" font-size="16" font-family="sans-serif">${escape(phase.toUpperCase() + ' · ' + file + ' · scaled preview')}</text></svg>`);
      composite.push({ input: caption, left: x, top: y }, { input: thumbnail, left: x, top: y + 32 });
    }
    await sharp({ create: { width: tileWidth * columns, height: tileHeight * Math.ceil(group.length / columns), channels: 3, background: '#d9dee7' } })
      .composite(composite).png().toFile(`${root}/comparison/${prefix}-${Math.floor(start / 4) + 1}.png`);
  }
}
for (const phase of ['baseline', 'after']) await sheets(phase, pairs.map(item => item.file), `${phase}-sheet`);
const additional = (await readdir(`${root}/after`)).filter(file => file.endsWith('.png') && !pairs.some(pair => pair.file === file)).sort();
await sheets('after', additional, 'additional-sheet');

const rows = pairs.map(pair => `<article id="${escape(pair.file)}"><h2>${escape(pair.file)}</h2><p>${pair.viewport.width} × ${pair.viewport.height} CSS px · DPR ${pair.dpr} · ${pair.theme} / ${pair.background}</p><div class="pair">${['baseline', 'after'].map(phase => `<figure><figcaption>${phase === 'baseline' ? 'BEFORE' : 'AFTER'}</figcaption><a href="../${phase}/${pair.file}"><img loading="lazy" src="../${phase}/${pair.file}" alt="${phase} ${escape(pair.file)}"></a></figure>`).join('')}</div></article>`).join('\n');
await writeFile(`${root}/comparison/index.html`, `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>GESTURE-READING-V2 · 视觉审阅</title><style>body{margin:24px auto;max-width:1680px;padding:0 20px;background:#eef1f6;color:#202938;font:16px/1.6 system-ui}h1{font-size:28px}h2{font-size:18px;overflow-wrap:anywhere}header{max-width:1000px}article{padding:24px 0;border-top:1px solid #b8c3d4}.pair{display:grid;grid-template-columns:1fr 1fr;gap:16px}figure{margin:0;min-width:0}figcaption{font-weight:700;margin-bottom:8px}img{width:100%;height:auto;display:block}a{color:#344cc5}code{overflow-wrap:anywhere}@media(max-width:600px){body{padding:0 12px;margin:16px auto}.pair{gap:6px}}</style><header><h1>Gesture 阅读体验 V2 · 待人工视觉审定</h1><p>状态：SUBMITTED_FOR_VISUAL_REVIEW。此页展示真实浏览器证据，不代表美术批准或生产发布许可。</p><p>BEFORE <code>${before.head}</code><br>AFTER 应用源码 <code>${after.head}</code><br>Chromium ${manifest.browser} · 同浏览器、同 viewport、同 DPR、同输入数据。</p><p>欢迎帖来自 trackView=0 的冻结只读快照；长 Markdown、短贴及扩展 Boost 为明确标注的本地测试数据。图片可点击查看原始分辨率。左右图使用相同显示比例；不同阅读位置按同一内容锚点居中，原始 scrollY 记录在 <a href="pairs.json">pairs.json</a>。外围动态粒子未逐帧同步。</p><p><a href="../audit.md">审计与日志</a> · <a href="../acceptance.json">验收记录</a> · <a href="../design-tokens.json">设计 Token</a></p></header>${rows}<h2>额外交互证据（本地数据）</h2>${additional.map(file => `<p><a href="../after/${file}">${escape(file)}</a></p>`).join('')}</html>`);
console.log(JSON.stringify({ pairs: pairs.length, additional: additional.length, browser: manifest.browser, sourceHead: after.head, gallery: `${root}/comparison/index.html` }));
