// Only the bundled originals have derivatives. Leave custom paths, query strings and remote URLs intact.
const covers = /^\/media\/shijianus\/(default\.png|(?:geek-cover|frontend|hero|network|system|workbench)\.jpg)$/;
const albums = /^\/media\/audio\/covers\/(way_back_home|kanojo_wa_tabi_ni_deru|irony_scop)\.jpg$/;

export type CoverWidth = 320 | 640 | 960 | 1280 | 1600;

export function coverImage(src: string, width: CoverWidth) {
  const file = covers.exec(src)?.[1];
  return file ? `/media/preview/${file.slice(0, -4)}-${width}.webp` : src;
}

const authorAvatar = /^(?:https:\/\/(?:blog\.epocanvas\.com|shijian\.us))?\/media\/shijianus\/avatar\.jpg$/;

export function avatarImage(src: string) {
  return authorAvatar.test(src) ? '/media/preview/avatar-256.webp' : src;
}

export function albumImage(src: string, width: 64 | 192) {
  const name = albums.exec(src)?.[1];
  return name ? `/media/preview/${name}-${width}.webp` : src;
}
