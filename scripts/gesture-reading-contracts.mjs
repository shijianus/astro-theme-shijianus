import assert from 'node:assert/strict';

export function rgb(color) {
  if (color.startsWith('#')) return color.slice(1).match(/../g).map(v => parseInt(v, 16));
  const values = color.match(/[\d.]+/g)?.map(Number);
  assert.ok(values?.length >= 3, `Unsupported computed color: ${color}`);
  return color.startsWith('color(srgb') ? values.slice(0, 3).map(v => v * 255) : values.slice(0, 3);
}
export function contrast(a, b) {
  const luminance = value => rgb(value).map(v => v / 255).map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4)
    .reduce((sum, v, i) => sum + v * [.2126,.7152,.0722][i], 0);
  const x = luminance(a), y = luminance(b);
  return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);
}
export function readReadingColors() {
  const style = (selector, pseudo) => getComputedStyle(document.querySelector(selector), pseudo);
  const shell = style('.gd-detail-shell', '::before');
  const scene = style('#web_bg');
  const { theme, background } = document.documentElement.dataset;

  return {
    theme, background,
    surface: style('.gd-reading-canvas').backgroundColor,
    veil: shell.content === 'none' ? null : shell.backgroundColor,
    feather: shell.maskImage,
    backdrop: style('html').getPropertyValue('--global-bg').trim(),
    sceneColors: scene.backgroundImage.match(/rgba?\([^)]*\)/g) || [],
    body: style('.gd-floor-markdown').color,
    metadata: style('.gd-first-date').color,
    active: style('.gd-tl-thumb').backgroundColor,
    track: style('.gd-tl-rail', '::before').backgroundColor,
    panel: document.querySelector('.gd-popover-panel') ? style('.gd-popover-panel').backgroundColor : null,
  };
}

function alpha(color) {
  return color.startsWith('rgba') ? Number(color.split(',')[3].slice(0, -1)) : 1;
}

function composite(foreground, background) {
  const opacity = alpha(foreground);
  const baseChannels = rgb(background);
  const channels = rgb(foreground).map((value, index) =>
    Math.round(value * opacity + baseChannels[index] * (1 - opacity)));
  return `rgb(${channels.join(', ')})`;
}

export function assertReadingColors({ theme, background, surface, veil, feather, backdrop, sceneColors, body, metadata, active, track, panel }) {
  assert.equal(surface, 'rgba(0, 0, 0, 0)', 'Reader uses the site background');
  const darkScenery = background === 'universe' || (theme === 'dark' && background === 'snow');
  if (darkScenery) {
    assert.ok(veil && alpha(veil) > 0 && alpha(veil) < 1, `Obsidian tint is translucent: ${veil}`);
    assert.notEqual(feather, 'none', 'Obsidian tint blends at the edges');
  } else {
    assert.equal(veil, null, 'The native snow or clean scene renders directly');
  }

  // Check the native gradient stops and translucent overlays over the base colors.
  const baseColors = sceneColors.filter(color => alpha(color) === 1);
  if (!baseColors.length) baseColors.push(backdrop);
  const overlays = sceneColors.filter(color => alpha(color) > 0 && alpha(color) < 1);
  for (const base of baseColors) {
    const scene = [base, ...overlays.map(color => composite(color, base))];
    for (const color of scene) {
      const underText = veil ? composite(veil, color) : color;
      assert.ok(contrast(body, underText) >= 4.5, `Body AA: ${body} on ${underText}`);
      assert.ok(contrast(metadata, underText) >= 4.5, `Metadata AA: ${metadata} on ${underText}`);
      assert.ok(contrast(active, underText) >= 3, `Active navigation contrast: ${active} on ${underText}`);
      assert.ok(contrast(track, underText) >= 3, `Track contrast: ${track} on ${underText}`);
    }
  }
  if (panel) assert.ok(contrast(body, panel) >= 4.5, `Portal contrast: ${panel}`);
}
