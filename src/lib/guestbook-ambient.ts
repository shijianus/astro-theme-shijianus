// Keep the native sky gradient. Small independent layers avoid repainting
// multiple viewport-sized canvases behind the translucent reading column.
export function initGuestbookAmbient() {
  const sky = document.getElementById('web_bg');
  if (!sky) return;
  const layer = document.createElement('div');
  layer.className = 'gb-ambient';
  sky.append(layer);
  let previous = '';
  const draw = () => {
    const background = document.documentElement.dataset.background;
    const snow = background === 'snow';
    const density = Math.max(1, Math.min(4, Math.round(innerWidth * innerHeight / 420000)));
    const key = background + ':' + density;
    if (key === previous) return;
    previous = key;
    layer.replaceChildren();
    if (!snow && background !== 'universe') return;

    const count = (snow ? 14 : 96) * density;
    const fragment = document.createDocumentFragment();
    const stars: string[] = [];
    for (let i = 0; i < count; i++) {
      const cluster = !snow && i < count * .38;
      const x = cluster ? Math.random() ** 1.4 * 55 : Math.random() * 100;
      const y = cluster ? 100 - Math.random() ** 1.4 * 55 : Math.random() * 100;
      const depth = Math.random();
      const alpha = (.18 + depth * .56).toFixed(2);
      if (!snow && i >= 4 * density) {
        stars.push(`${x.toFixed(2)}vw ${y.toFixed(2)}vh 0 rgb(249 228 180 / ${alpha})`);
        continue;
      }
      const dot = document.createElement('i');
      const size = snow ? 2 + depth * 4 : 1 + depth * 1.6;
      dot.style.left = x + '%';
      dot.style.top = y + '%';
      dot.style.width = dot.style.height = size + 'px';
      dot.style.opacity = alpha;
      dot.style.animationDuration = (snow ? 35 - depth * 24 : 6 + depth * 9) + 's';
      dot.style.animationDelay = -Math.random() * 35 + 's';
      fragment.append(dot);
    }
    if (stars.length) layer.style.setProperty('--gb-stars', stars.join(','));
    layer.append(fragment);
  };
  const observer = new MutationObserver(draw);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-background'] });
  window.addEventListener('resize', draw);
  draw();
  return () => {
    observer.disconnect();
    window.removeEventListener('resize', draw);
    layer.remove();
  };
}
