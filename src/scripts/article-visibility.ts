// Each enhancement observes its own targets. Seeing one kind of diagram never loads another renderer.
export function observeArticleBlocks<T extends HTMLElement = HTMLElement>(
  selector: string,
  draw: (block: T, signal: AbortSignal) => Promise<void>,
  { redrawOnThemeChange = false, margin = 320 } = {},
) {
  let current: AbortController | undefined;

  const mount = (root: ParentNode) => {
    current?.abort();
    current = new AbortController();
    const { signal } = current;
    const blocks = root.querySelectorAll<T>(selector);
    if (!blocks.length) return;

    if (redrawOnThemeChange) {
      const theme = document.documentElement.dataset.theme;
      const observer = new MutationObserver(() => {
        if (document.documentElement.dataset.theme !== theme) mount(root);
      });
      observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
      signal.addEventListener('abort', () => observer.disconnect(), { once: true });
    }

    const start = (block: T) => {
      if (!signal.aborted && block.isConnected) {
        void draw(block, signal).catch((error) => console.warn('Article enhancement failed:', error));
      }
    };

    if (typeof IntersectionObserver !== 'undefined') {
      const observer = new IntersectionObserver((entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          observer.unobserve(entry.target);
          start(entry.target as T);
        }
      }, { rootMargin: `${margin}px 0px` });
      blocks.forEach((block) => observer.observe(block));
      signal.addEventListener('abort', () => observer.disconnect(), { once: true });
      return;
    }

    // Older webviews still defer offscreen blocks and hidden tabs.
    const remaining = new Set(blocks);
    const check = () => {
      for (const block of remaining) {
        const { width, height, top, bottom } = block.getBoundingClientRect();
        if (!width || !height || bottom < -margin || top > window.innerHeight + margin) continue;
        remaining.delete(block);
        start(block);
      }
    };
    window.addEventListener('scroll', check, { signal, passive: true, capture: true });
    window.addEventListener('resize', check, { signal });
    document.addEventListener('toggle', check, { signal, capture: true });
    document.addEventListener('click', check, { signal });
    check();
  };

  const ready = () => { if (!current) mount(document); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ready, { once: true });
  else ready();
  document.addEventListener('astro:page-load', ready);
  document.addEventListener('astro:before-swap', () => {
    current?.abort();
    current = undefined;
  });
  window.addEventListener('shijianus:article-content', (event) => {
    const root = (event as CustomEvent).detail;
    if (root instanceof HTMLElement) mount(root);
  });
}
