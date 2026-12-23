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
    if (!snow) return;

    const count = 14 * density;
    const fragment = document.createDocumentFragment();
    for (let i = 0; i < count; i++) {
      const x = Math.random() * 100;
      const y = Math.random() * 100;
      const depth = Math.random();
      const alpha = (.18 + depth * .56).toFixed(2);
      const dot = document.createElement('i');
      const size = 2 + depth * 4;
      dot.style.left = x + '%';
      dot.style.top = y + '%';
      dot.style.width = dot.style.height = size + 'px';
      dot.style.opacity = alpha;
      dot.style.animationDuration = (35 - depth * 24) + 's';
      dot.style.animationDelay = -Math.random() * 35 + 's';
      fragment.append(dot);
    }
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
