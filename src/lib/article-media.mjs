import { parseFragment } from 'parse5';

const playerLabels = {
  'zh-CN': ['加载 {site} 播放器', '在 {site} 观看', '{site} 视频播放器'],
  'zh-Hant': ['載入 {site} 播放器', '在 {site} 觀看', '{site} 影片播放器'],
  en: ['Load {site} player', 'Watch on {site}', '{site} video player'],
  de: ['{site}-Player laden', 'Auf {site} ansehen', '{site}-Videoplayer'],
  es: ['Cargar reproductor de {site}', 'Ver en {site}', 'Reproductor de vídeo de {site}'],
  fr: ['Charger le lecteur {site}', 'Regarder sur {site}', 'Lecteur vidéo {site}'],
};

const escape = (value) => value.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

// Only these bundled images have verified derivatives. Preserve custom and
// remote URLs, and keep the original available to the article lightbox.
export function articleImageSource(src) {
  if (src === '/media/shijianus/avatar.jpg') return '/media/preview/avatar-256.webp';
  const album = /^\/media\/audio\/covers\/(way_back_home|kanojo_wa_tabi_ni_deru|irony_scop)\.jpg$/.exec(src)?.[1];
  if (album) return `/media/preview/${album}-192.webp`;
  const name = /^\/media\/shijianus\/(default\.png|(?:geek-cover|frontend|hero|network|system|workbench)\.jpg)$/.exec(src)?.[1];
  return name ? `/media/preview/${name.slice(0, -4)}-${name === 'default.png' ? 640 : 1280}.webp` : src;
}

function videoPlaceholder(attrs, lang, inVideoCard) {
  if (!attrs.src || 'srcdoc' in attrs) return;
  const src = attrs.src.trim().replace(/^\/\//, 'https://');
  if (!URL.canParse(src)) return;
  const url = new URL(src);
  if (!['https:', 'http:'].includes(url.protocol)) return;

  let site = url.hostname;
  let link = url;
  if (/^(?:www\.)?youtube(?:-nocookie)?\.com$/.test(site)) {
    site = 'YouTube';
    const id = url.pathname.match(/^\/embed\/([\w-]+)\/?$/)?.[1];
    if (id && id !== 'videoseries') {
      link = new URL('https://www.youtube.com/watch');
      link.searchParams.set('v', id);
      if (url.searchParams.has('start')) link.searchParams.set('t', url.searchParams.get('start'));
      if (url.searchParams.has('list')) link.searchParams.set('list', url.searchParams.get('list'));
    }
  } else if (site === 'player.bilibili.com' || site === 'www.bilibili.com') {
    site = 'Bilibili';
    const id = url.searchParams.get('bvid');
    if (id && /^BV[\w-]+$/.test(id)) {
      link = new URL(`https://www.bilibili.com/video/${id}/`);
      if (url.searchParams.has('page')) link.searchParams.set('p', url.searchParams.get('page'));
    }
  } else if (!inVideoCard && site !== 'player.vimeo.com') {
    return;
  }

  const locale = /^zh-(?:Hant|TW|HK)/i.test(lang) ? 'zh-Hant' : String(lang).toLowerCase().split('-')[0];
  const labels = Object.hasOwn(playerLabels, locale) ? playerLabels[locale] : playerLabels['zh-CN'];
  const [load, watch, title] = labels.map((text) => text.replace('{site}', site));
  const options = ['allow', 'allowfullscreen', 'sandbox', 'referrerpolicy']
    .filter((name) => name in attrs).map((name) => ` data-${name}="${escape(attrs[name])}"`).join('');
  return `<span class="article-video"><button type="button" class="article-video__load" disabled data-player-src="${escape(src)}" data-player-title="${escape(attrs.title?.trim() || title)}"${options}>${escape(load)}</button><a href="${escape(link.href)}" target="_blank" rel="noopener noreferrer">${escape(watch)}</a></span>`;
}

// Markdown HTML nodes can be partial tags/containers. Patch only media ranges, not the surrounding HTML.
export function prepareArticleMedia(html, lang) {
  if (!/<(?:iframe|img|video|audio)\b/i.test(html)) return html;
  const fragment = parseFragment(html, { sourceCodeLocationInfo: true });
  const edits = [];
  const visit = (node, avatar = false, videoCard = false, deferSource = false) => {
    const { tagName, sourceCodeLocation: loc } = node;
    if (!tagName || tagName === 'pre' || tagName === 'code') return;
    const attrs = Object.fromEntries(node.attrs.map(({ name, value }) => [name, value]));
    const classes = attrs.class?.split(/\s+/);
    avatar ||= classes?.includes('chat-avatar');
    videoCard ||= classes?.includes('video-embed-card');
    if (loc?.startTag) {
      const { startOffset, endOffset } = loc.startTag;
      if (tagName === 'iframe') {
        const placeholder = videoPlaceholder(attrs, lang, videoCard);
        if (placeholder) edits.push([startOffset, loc.endTag?.endOffset ?? endOffset, placeholder]);
      } else if (tagName === 'img') {
        const defaults = `${'loading' in attrs ? '' : ' loading="lazy"'}${'decoding' in attrs ? '' : ' decoding="async"'}`;
        const original = attrs.src;
        const optimized = articleImageSource(original);
        if (optimized !== original && !attrs.srcset && !attrs['data-original-src']) {
          const src = loc.attrs.src;
          edits.push([src.startOffset, src.endOffset, `src="${optimized}" data-original-src="${escape(original)}"`]);
        }
        if (defaults) edits.push([startOffset + 4, startOffset + 4, defaults]);
      } else if (tagName === 'video' || tagName === 'audio' || (tagName === 'source' && deferSource)) {
        if (tagName === 'audio' && !('autoplay' in attrs)) attrs.preload = 'none';
        if (tagName === 'video') {
          if (!attrs.preload || attrs.preload === 'metadata') attrs.preload = 'none';
          deferSource = avatar && 'autoplay' in attrs;
        }
        if (deferSource) {
          for (const name of ['autoplay', 'src', 'poster']) {
            if (!(name in attrs)) continue;
            attrs[`data-chat-${name}`] = attrs[name];
            delete attrs[name];
          }
        }
        const attributes = Object.entries(attrs).map(([name, value]) => ` ${name}="${escape(value)}"`).join('');
        edits.push([startOffset, endOffset, `<${tagName}${attributes}>`]);
      }
    }
    for (const child of node.childNodes) visit(child, avatar, videoCard, deferSource);
  };
  for (const node of fragment.childNodes) visit(node);
  for (const [start, end, value] of edits.sort((a, b) => b[0] - a[0])) {
    html = html.slice(0, start) + value + html.slice(end);
  }
  return html;
}
