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
export function assertReadingColors({ surface, body, metadata, active, track, panel }) {
  assert.ok(!surface.startsWith('rgba') || surface.endsWith(', 1)'), `Reading surface must be opaque: ${surface}`);
  assert.ok(contrast(body,surface)>=4.5, `Body AA: ${body} on ${surface}`);
  assert.ok(contrast(metadata,surface)>=4.5, `Metadata AA: ${metadata} on ${surface}`);
  if(active) assert.ok(contrast(active,surface)>=3, `Active navigation contrast: ${active}`);
  if(track) assert.ok(contrast(track,surface)>=3, `Track contrast: ${track}`);
  if(panel) assert.ok(contrast(body,panel)>=4.5, `Portal contrast: ${panel}`);
}
