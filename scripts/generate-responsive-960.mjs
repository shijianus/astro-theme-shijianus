import sharp from 'sharp';
import { mkdirSync } from 'node:fs';
// Fill the 640 -> 1280 gap for 2x mobile screens. Never overwrite originals or
// existing derivatives; all responsive candidates retain their real width.
mkdirSync('public/media/preview', { recursive: true });
for (const file of ['default.png', 'geek-cover.jpg', 'frontend.jpg', 'hero.jpg', 'network.jpg', 'system.jpg', 'workbench.jpg']) {
  const output = `public/media/preview/${file.slice(0,-4)}-960.webp`;
  const info = await sharp(`public/media/shijianus/${file}`).rotate().resize({ width: 960 }).webp({ quality: 76, effort: 5 }).toFile(output);
  console.log(JSON.stringify({ output, width: info.width, height: info.height, bytes: info.size }));
}
