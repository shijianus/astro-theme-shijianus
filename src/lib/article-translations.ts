import type { CollectionEntry } from 'astro:content';
import { getPostCanonicalSlug, LANG_SUFFIX_REGEX, normalizeLangCode } from './content';

type Post = CollectionEntry<'posts'>;

export function articleLanguage(post: Post) {
  return normalizeLangCode(post.data.lang || post.id.match(LANG_SUFFIX_REGEX)?.[1] || 'zh-CN');
}

function groupKey(value: string) {
  return value.toLowerCase().replace(/[._-]+/g, '-');
}

export function articleTranslations(posts: Post[], entry: Post) {
  const base = groupKey(getPostCanonicalSlug(entry.id));
  const key = groupKey(entry.data.i18nKey || base);
  const byLanguage = new Map<string, Post>();
  for (const post of posts) {
    if (post.data.draft || Boolean(post.data.access) !== Boolean(entry.data.access)) continue;
    const slug = groupKey(getPostCanonicalSlug(post.id));
    const postKey = groupKey(post.data.i18nKey || slug);
    if (postKey !== key && slug !== base && postKey !== base) continue;
    const lang = articleLanguage(post);
    if (!byLanguage.has(lang) || !post.data.isAiGenerated) byLanguage.set(lang, post);
  }
  return byLanguage;
}
