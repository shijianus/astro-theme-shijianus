import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { parse } from 'parse5';

// Check the actual static export, not the source tags or unreferenced chunks.
const root = resolve(process.argv[2] || 'dist');
const read = (path) => readFileSync(join(root, path, 'index.html'), 'utf8');
const attr = (node, name) => node.attrs?.find((a) => a.name === name)?.value;
function elements(html) {
  const result = [];
  const visit = (node) => {
    if (node.tagName) result.push(node);
    node.childNodes?.forEach(visit);
  };
  visit(parse(html));
  return result;
}
const byClass = (nodes, name) => nodes.filter((el) => attr(el, 'class')?.split(/\s+/).includes(name));
const byId = (nodes, id) => nodes.find((el) => attr(el, 'id') === id);
const complex = 'content-formats-and-markup-mastery';
let articles = 0;
let translations = 0;
let placeholders = 0;
function checkMedia(nodes, slug) {
  const embeds = nodes.filter((n) => n.tagName === 'iframe' && /youtube|bilibili|player\.vimeo/.test(attr(n, 'src')));
  assert.equal(embeds.length, 0, `${slug}: player loaded before user action`);
  placeholders += byClass(nodes, 'article-video__load').length;
  for (const node of nodes) {
    const src = attr(node, 'src');
    if (src?.startsWith('/media/preview/')) assert(existsSync(join(root, src)), `Missing ${src}`);
    if (attr(node, 'data-footer-src') || attr(node, 'data-chat-autoplay') !== undefined) {
      assert(!src && !attr(node, 'poster'), `${slug}: eager decorative video`);
    }
  }
}
for (const dir of readdirSync(join(root, 'posts'))) {
  const html = read(`posts/${dir}`);
  if (!html.includes('id="article-container"')) continue;
  const nodes = elements(html);
  const bodies = byClass(nodes, 'article-translation-variant');
  if (byClass(nodes, 'content-access-panel--server').length) {
    assert.equal(bodies.length, 0, `${dir}: protected body mounted`);
    assert(!byId(nodes, 'shijianus-protected-variants-template'), `${dir}: unprocessed protected template`);
    assert(!html.includes('/post-translations/'), `${dir}: public fragment for gated article`);
    continue;
  }
  if (attr(byId(nodes, 'article-container'), 'data-route') !== 'normal') continue;
  articles++;
  assert.equal(bodies.length, 1, `${dir}: expected just the original body`);
  assert(byClass(nodes, 'variant-toc-list').length <= 1, `${dir}: hidden TOCs`);
  checkMedia(nodes, dir);
  const data = byId(nodes, 'shijianus-article-variants-data');
  if (!data) continue;
  const { defaultLang, availableLangs, variantsMeta } = JSON.parse(data.childNodes[0].value);
  assert.equal(attr(bodies[0], 'data-lang'), defaultLang);
  if (dir === complex) {
    assert.equal(availableLangs.length, 6);
    assert(byClass(nodes, 'article-video__load').length >= 2);
    console.log({ dir, languages: availableLangs, elements: nodes.length, bytes: Buffer.byteLength(html), gzip: gzipSync(html).length });
  }
  for (const lang of availableLangs) {
    if (lang === defaultLang) continue;
    const { src } = variantsMeta[lang];
    assert(src?.startsWith('/post-translations/'), `${dir}/${lang}: missing URL`);
    const fragment = elements(read(decodeURIComponent(src)));
    const translated = byClass(fragment, 'article-translation-variant');
    assert.equal(translated.length, 1, `${src}: unexpected body count`);
    assert.equal(attr(translated[0], 'data-lang'), lang, `${src}: wrong translation`);
    assert(!byId(fragment, 'page-header'), `${src}: included layout`);
    checkMedia(fragment, src);
    translations++;
  }
}
assert(articles && translations && placeholders);
for (const path of ['', 'archives', 'guestbook', 'posts/readable-geek-interfaces']) {
  const html = read(path);
  const nodes = elements(html);
  checkMedia(nodes, path);
  assert(!nodes.some((node) => /(?:mindmap-runtime|cn2t\.|\/full\.)/.test(attr(node, 'src') || attr(node, 'href'))), `${path}: eager heavy dependency`);
  const css = nodes.filter((node) => attr(node, 'rel') === 'stylesheet').map((node) => attr(node, 'href'));
  const article = path.startsWith('posts/');
  assert.equal(css.some((href) => href.includes('ContentFeatureEnhancer.')), article, `${path}: article CSS scope`);
  assert(!nodes.some((node) => node.tagName === 'img' && attr(node, 'src') === '/media/shijianus/default.png'), `${path}: unscaled fallback`);
  assert(!byId(nodes, 'local-search') && !byClass(nodes, 'theme-account-overlay').length, `${path}: inactive dialogs rendered`);
  const consolePanel = byId(nodes, 'console');
  assert(!consolePanel || attr(consolePanel, 'aria-hidden') === 'false', `${path}: hidden activity grid rendered`);
  if (article) {
    const hero = byId(nodes, 'post-top-bg');
    const preload = nodes.find((node) => attr(node, 'rel') === 'preload' && attr(node, 'as') === 'image');
    assert(hero && preload && attr(hero, 'srcset') && attr(hero, 'sizes'), `${path}: missing responsive hero`);
    assert.equal(attr(preload, 'imagesrcset'), attr(hero, 'srcset'), `${path}: mismatched image candidates`);
    assert.equal(attr(preload, 'imagesizes'), attr(hero, 'sizes'), `${path}: mismatched image sizes`);
  }
  if (!path) {
    const priority = nodes.filter((node) => node.tagName === 'img' && attr(node, 'fetchpriority') === 'high');
    const focus = priority.filter((node) => {
      for (let parent = node.parentNode; parent; parent = parent.parentNode) {
        if (attr(parent, 'id') === 'home_top') return attr(node, 'srcset')?.includes('320w');
      }
      return false;
    });
    assert.equal(focus.length, 2, 'Expected responsive mobile and desktop priority covers');
    assert.equal(attr(focus[0], 'sizes'), attr(focus[1], 'sizes'));
    assert.equal(attr(focus[0], 'srcset'), attr(focus[1], 'srcset'));
    assert(!html.includes("prefetchFeedPage('/page/2/')"), 'Unconditional page two prefetch');
    assert(nodes.some((node) => node.tagName === 'img' && attr(node, 'loading') === 'eager' && attr(node, 'fetchpriority') === 'high'), 'Missing priority cover');
  }
  console.log({ path: '/' + path, elements: nodes.length, gzip: gzipSync(html).length });
}
console.log({ articles, translations, placeholders });
