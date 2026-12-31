import { normalizeLang } from '../config/i18n';

type Variant = { title: string; summary: string; tags: string[]; src?: string };
type ArticleLanguages = {
  defaultLang: string;
  variantsMeta: Record<string, Variant>;
};

declare global {
  interface Window {
    switchArticleLanguage?: (lang: string) => Promise<void>;
  }
}

const selector = '.article-translation-variant';
const headingSelector = 'h2[id], h3[id], h4[id], h5[id], h6[id]';

function capturePosition(body: HTMLElement) {
  if (window.scrollY < 150) return;
  const rect = body.getBoundingClientRect();
  if (rect.top > 110 || rect.height === 0) return;
  const headings = Array.from(body.querySelectorAll(headingSelector));
  const index = headings.findLastIndex((el) => el.getBoundingClientRect().top <= 110);
  const heading = headings[index];
  return {
    index, id: heading?.id, offset: heading?.getBoundingClientRect().top ?? 0,
    progress: (110 - rect.top) / rect.height, after: rect.bottom <= 110 ? rect.bottom : null,
  };
}

function restorePosition(body: HTMLElement, position: ReturnType<typeof capturePosition>) {
  if (!position) return;
  const rect = body.getBoundingClientRect();
  const match = (position.id && body.querySelector(`#${CSS.escape(position.id)}`)) ||
    body.querySelectorAll(headingSelector)[position.index];
  const delta = position.after !== null ? rect.bottom - position.after : match
    ? match.getBoundingClientRect().top - position.offset
    : rect.top + position.progress * rect.height - 110;
  window.scrollBy({ top: delta, behavior: 'instant' });
}

async function loadTranslation(src: string, lang: string, signal: AbortSignal) {
  const response = await fetch(src, { signal, mode: 'same-origin' });
  if (!response.ok) throw new Error(`Translation HTTP ${response.status}`);
  // Parse off-document so an error page or a superseded request cannot load media.
  const template = document.createElement('template');
  template.innerHTML = await response.text();
  const body = template.content.querySelector<HTMLElement>(selector);
  if (!body || body.dataset.lang !== lang) throw new Error('Unexpected translation');
  return body;
}

function updateMetadata(meta: Variant) {
  const title = document.querySelector('.post-hero__title-block h1');
  const lede = document.querySelector('.post-hero__lede');
  if (title) {
    document.title = document.title.replace(title.textContent || document.title, () => meta.title);
    title.textContent = meta.title;
  }
  if (lede) lede.textContent = meta.summary;
  const tags = document.querySelector('.post-meta__box__tag-list');
  if (tags) {
    tags.replaceChildren(...meta.tags.map((tag) => {
      const link = document.createElement('a');
      link.className = 'post-meta__box__tags';
      link.href = `/tags/${encodeURIComponent(tag.toLowerCase())}/`;
      link.innerHTML = '<span class="tags-punctuation"><i class="anzhiyufont anzhiyu-icon-tag"></i></span>';
      link.append(tag);
      return link;
    }));
  }
}

function initArticleLanguages(article: HTMLElement, { defaultLang, variantsMeta }: ArticleLanguages) {
  const root = document.documentElement;
  const mounted = new Map<string, HTMLElement>();
  let pending: AbortController | undefined;
  let requested = '';
  let switching: Promise<void> | undefined;

  function setLocale(lang: string, persist: boolean, locale = lang) {
    article.dataset.lang = lang;
    article.dir = mounted.get(lang)?.dir || 'ltr';
    root.dataset.localeVariant = root.lang = locale;
    root.dir = locale === lang ? article.dir : 'ltr';
    if (persist) {
      try {
        localStorage.setItem('shijianus-manual-locale-selected', locale);
        localStorage.setItem('shijianus-locale-variant', locale);
      } catch {}
    }
    window.dispatchEvent(new CustomEvent('shijianus:localechange', { detail: locale }));
  }

  function switchLanguage(raw: string, initial = false): Promise<void> {
    const locale = normalizeLang(raw);
    if (requested === locale && switching) return switching;
    switching = showTranslation(locale, initial);
    return switching;
  }

  async function showTranslation(locale: string, initial: boolean) {
    const lang = Object.hasOwn(variantsMeta, locale) ? locale : defaultLang;
    pending?.abort();
    pending = undefined;
    requested = '';
    article.removeAttribute('aria-busy');

    const previous = article.querySelector<HTMLElement>(`${selector}:not([style*="display: none"])`);
    if (!previous) return; // Protected article not yet unlocked.
    const current = previous.dataset.lang || defaultLang;
    if (current === lang) return;
    if (!mounted.size) {
      article.querySelectorAll<HTMLElement>(selector).forEach((el) => mounted.set(el.dataset.lang!, el));
    }
    const meta = variantsMeta[lang];
    let next = mounted.get(lang);
    if (!next && meta.src) {
      const controller = new AbortController();
      pending = controller;
      requested = lang;
      article.setAttribute('aria-busy', 'true');
      try {
        next = await loadTranslation(meta.src, lang, controller.signal);
        if (controller.signal.aborted) return;
        mounted.set(lang, next);
      } catch {
        if (controller.signal.aborted) return;
        setLocale(current, !initial);
        window.dispatchEvent(new CustomEvent('shijianus:activity', {
          detail: { message: '译文加载失败，已保留当前正文，请重试。' },
        }));
        return;
      } finally {
        if (pending === controller) {
          pending = undefined;
          requested = '';
          article.removeAttribute('aria-busy');
        }
      }
    }
    if (!next) return;
    const position = capturePosition(previous);
    // Detach old bodies, including any running players. Preserve expanded sections on return.
    for (const el of mounted.values()) {
      if (el !== previous && el !== next && el.isConnected) el.remove();
    }
    previous.replaceWith(next);
    next.style.display = '';
    updateMetadata(meta);
    setLocale(lang, !initial, locale);
    window.dispatchEvent(new CustomEvent('shijianus:article-content', { detail: next }));
    restorePosition(next, position);
    if (initial && location.hash) {
      try { next.querySelector(`#${CSS.escape(decodeURIComponent(location.hash.slice(1)))}`)?.scrollIntoView(); } catch {}
    }
  }

  window.switchArticleLanguage = switchLanguage;
  window.addEventListener('shijianus:localechange', (event) => {
    const lang = (event as CustomEvent).detail;
    if (typeof lang === 'string') void switchLanguage(lang);
  });
  void switchLanguage(root.dataset.localeVariant || defaultLang, true);
}

const data = document.getElementById('shijianus-article-variants-data');
const article = document.getElementById('article-container');
if (article && data?.textContent) initArticleLanguages(article, JSON.parse(data.textContent));
