import type { CollectionEntry } from 'astro:content';
import { coverImage, type CoverWidth } from './media-variants.ts';

type PostEntry = CollectionEntry<'posts'>;

export const PROTECTED_POST_TITLE = '受限文章';
export const PROTECTED_POST_SUMMARY = '这篇文章设置了访问条件，需完成验证后才会展示正文。';
export const PROTECTED_POST_CATEGORY = '受限内容';
export const PROTECTED_POST_GROUP = 'protected';
export const DEFAULT_POST_COVER = '/media/shijianus/default.png';
export const REMOTE_FALLBACK_COVER =
  'https://drawing.shijian.qzz.io/file/AgACAgEAAyEGAAS6jkJbAAMUapQaP6X-fJmi1j0qYD5NgooECLwAAlEMaxuQM6BEoSo1dHbP8ioBAAMCAAN3AAM9BA.png';
export const PROTECTED_POST_COVER = DEFAULT_POST_COVER;

import { normalizeLang } from '../config/i18n.ts';

export const LANG_SUFFIX_REGEX = /(?:[._-])(en|zh-hant|zh-cn|zh-hans|zh-tw|zh-hk|zh-mo|fr|es|de|ja|ko|ru|it|pt|pt-br|vi|ar|nl|pl|tr|sv|no|da|fi|th|id|uk|cs|el|he|ro|hu)$/i;

export const normalizeLangCode = normalizeLang;

export function getPostCanonicalSlug(id: string): string {
  let current = id;
  while (LANG_SUFFIX_REGEX.test(current)) {
    current = current.replace(LANG_SUFFIX_REGEX, '');
  }
  return current.replace(/[._-]+$/, '');
}

export function getPostPath(entry: Pick<PostEntry, 'id'>) {
  const canonical = getPostCanonicalSlug(entry.id);
  const clean = canonical.includes('.') ? canonical.replace(/\./g, '-') : canonical;
  return `/posts/${clean}/`;
}

export function encodePathSegment(value: string) {
  return encodeURIComponent(value).replace(/%20/g, '-');
}

export function getCategoryPath(labelOrSlug: string) {
  return `/categories/${encodePathSegment(slugifySegment(labelOrSlug))}/`;
}

export function getTagPath(labelOrSlug: string) {
  return `/tags/${encodePathSegment(slugifySegment(labelOrSlug))}/`;
}

export function sortPostsByDate(posts: PostEntry[]) {
  return [...posts]
    .filter((entry) => !entry.data.draft)
    .sort((left, right) => {
      const stickyDelta = (right.data.sticky ?? 0) - (left.data.sticky ?? 0);
      if (stickyDelta !== 0) return stickyDelta;
      return right.data.pubDate.valueOf() - left.data.pubDate.valueOf();
    });
}

export function resolveCategory(entry: PostEntry) {
  const cat = entry.data.category ?? entry.data.space ?? 'uncategorized';
  if (cat.toLowerCase() === 'examples' || cat.toLowerCase() === 'example') {
    return '示例';
  }
  return cat;
}

export function resolveGroup(entry: PostEntry) {
  return entry.data.group ?? 'General';
}

function originalCover(entry: PostEntry) {
  return entry.data.cover || entry.data.coverVideoPoster || entry.data.image?.url || '';
}

// Supply the same candidates to the preload scanner and the rendered image.
function responsiveCover(source: string, sizes: string, hero = false) {
  const src = coverImage(source, hero ? 1600 : 640);
  if (src === source) return { src, srcset: undefined, sizes: undefined };
  const widths: CoverWidth[] = hero ? [640, 960, 1280, 1600] : [320, 640, 960, 1280];
  const srcset = widths.map((width) => `${coverImage(source, width)} ${width}w`).join(', ');
  return { src, srcset, sizes };
}

export function articleCoverAttributes(entry: PostEntry) {
  const source = originalCover(entry);
  if (entry.data.coverVideo) return { src: coverImage(source, 1600), srcset: undefined, sizes: undefined };
  return responsiveCover(source, '(max-width: 768px) 100vw, min(83vw, 1300px)', true);
}

export function resolveCover(entry: PostEntry, width: CoverWidth = 640) {
  return coverImage(originalCover(entry) || DEFAULT_POST_COVER, width);
}

export function resolveCoverAlt(entry: PostEntry) {
  return entry.data.coverAlt ?? entry.data.image?.alt ?? entry.data.title;
}

export function resolveCoverVideo(entry: PostEntry) {
  return entry.data.coverVideo ?? '';
}

export function hasPostAccess(entry: PostEntry) {
  return Boolean(entry.data.access);
}

export function isProtectedPost(entry: PostEntry) {
  return hasPostAccess(entry);
}

export function getPostI18nKey(entry: PostEntry): string {
  if (entry.data.i18nKey) return entry.data.i18nKey;
  return getPostCanonicalSlug(entry.id);
}

export function getPublicPosts(
  posts: PostEntry[],
  options: { deduplicateI18n?: boolean; preferredLocale?: string } = {},
) {
  const sorted = sortPostsByDate(posts).filter((entry) => !hasPostAccess(entry));
  const deduplicate = options.deduplicateI18n ?? true;
  if (!deduplicate) return sorted;

  const map = new Map<string, PostEntry>();
  for (const post of sorted) {
    const key = getPostI18nKey(post);
    const existing = map.get(key);
    if (!existing) {
      map.set(key, post);
    } else {
      const existingHasSuffix = LANG_SUFFIX_REGEX.test(existing.id);
      const currentHasSuffix = LANG_SUFFIX_REGEX.test(post.id);
      if (existingHasSuffix && !currentHasSuffix) {
        map.set(key, post);
      }
    }
  }

  return Array.from(map.values());
}

export function getDisplayPostTitle(entry: PostEntry, revealProtected = false) {
  return revealProtected || !hasPostAccess(entry) ? entry.data.title : PROTECTED_POST_TITLE;
}

export function getDisplayPostCategory(entry: PostEntry, revealProtected = false) {
  return revealProtected || !hasPostAccess(entry) ? resolveCategory(entry) : PROTECTED_POST_CATEGORY;
}

export function getDisplayPostGroup(entry: PostEntry, revealProtected = false) {
  return revealProtected || !hasPostAccess(entry) ? resolveGroup(entry) : PROTECTED_POST_GROUP;
}

export function getDisplayPostSummary(entry: PostEntry, maxLength = 170, revealProtected = false) {
  if (revealProtected || !hasPostAccess(entry)) {
    return getExcerpt(entry, maxLength);
  }

  return PROTECTED_POST_SUMMARY;
}

export function resolveDisplayCover(entry: PostEntry, revealProtected = false, width: CoverWidth = 640) {
  return revealProtected || !hasPostAccess(entry) ? resolveCover(entry, width) : coverImage(PROTECTED_POST_COVER, width);
}

export function cardCoverAttributes(entry: PostEntry, sizes = 'auto, (max-width: 767px) 100vw, min(48vw, 560px)') {
  const source = hasPostAccess(entry) ? PROTECTED_POST_COVER : originalCover(entry) || DEFAULT_POST_COVER;
  return responsiveCover(source, sizes);
}

export function resolveDisplayCoverAlt(entry: PostEntry, revealProtected = false) {
  return revealProtected || !hasPostAccess(entry) ? resolveCoverAlt(entry) : PROTECTED_POST_TITLE;
}

export function getExcerpt(entry: PostEntry, maxLength = 170) {
  const source = entry.data.description ?? entry.body.replace(/\s+/g, ' ').trim();
  if (source.length <= maxLength) return source;
  return `${source.slice(0, maxLength).trim()}...`;
}

export function estimateReadingMinutes(entry: PostEntry) {
  const tokenCount = estimateWordCount(entry);
  return Math.max(1, Math.round(tokenCount / 220));
}

// Astro can return fresh entry objects across routes. Invalidate by body on edits.
const wordCounts = new Map<string, { body: string; count: number }>();

export function estimateWordCount(entry: PostEntry) {
  const body = entry.body ?? '';
  const cached = wordCounts.get(entry.id);
  if (cached?.body === body) return cached.count;

  // Each word has at least one non-whitespace character, so this is also
  // the maximum of the previous compact length and whitespace token count.
  const count = body.replace(/[`#>*_[\]\(\)!\s-]/g, '').length;
  wordCounts.set(entry.id, { body, count });
  return count;
}

export function slugifySegment(value: string) {
  return value
    .trim()
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9\u4e00-\u9fa5]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function collectCategories(posts: PostEntry[], options: { includeProtected?: boolean } = {}) {
  const sourcePosts = options.includeProtected ? sortPostsByDate(posts) : getPublicPosts(posts);
  const categories = new Map<string, { label: string; slug: string; count: number }>();

  for (const post of sourcePosts) {
    const label = resolveCategory(post);
    const current = categories.get(label);
    categories.set(label, {
      label,
      slug: slugifySegment(label),
      count: (current?.count ?? 0) + 1,
    });
  }

  return [...categories.values()].sort((left, right) => right.count - left.count || left.label.localeCompare(right.label));
}

export function collectTags(posts: PostEntry[], options: { includeProtected?: boolean } = {}) {
  const sourcePosts = options.includeProtected ? sortPostsByDate(posts) : getPublicPosts(posts);
  const tags = new Map<string, { label: string; slug: string; count: number }>();

  for (const post of sourcePosts) {
    const seen = new Set<string>();
    for (const tag of post.data.tags) {
      const slug = slugifySegment(tag);
      if (!slug || seen.has(slug)) continue;
      seen.add(slug);
      const current = tags.get(slug);
      tags.set(slug, {
        label: current?.label ?? tag,
        slug,
        count: (current?.count ?? 0) + 1,
      });
    }
  }

  return [...tags.values()].sort((left, right) => right.count - left.count || left.label.localeCompare(right.label));
}

export function collectArchives(posts: PostEntry[], options: { includeProtected?: boolean } = {}) {
  const sourcePosts = options.includeProtected ? sortPostsByDate(posts) : getPublicPosts(posts);
  const archives = new Map<string, { year: number; month: number; label: string; count: number }>();

  for (const post of sourcePosts) {
    const year = post.data.pubDate.getFullYear();
    const month = post.data.pubDate.getMonth() + 1;
    const key = `${year}-${month}`;
    const label = `${year}.${String(month).padStart(2, '0')}`;
    const current = archives.get(key);

    archives.set(key, {
      year,
      month,
      label,
      count: (current?.count ?? 0) + 1,
    });
  }

  return [...archives.values()].sort((left, right) => {
    if (left.year !== right.year) return right.year - left.year;
    return right.month - left.month;
  });
}

export function getFeaturedPosts(posts: PostEntry[], limit = 4, options: { includeProtected?: boolean } = {}) {
  const sourcePosts = options.includeProtected ? sortPostsByDate(posts) : getPublicPosts(posts);
  return sourcePosts
    .filter((entry) => entry.data.featured || (entry.data.sticky ?? 0) > 0)
    .slice(0, limit);
}

export function getRelatedPosts(posts: PostEntry[], current: PostEntry, limit = 3, options: { includeProtected?: boolean } = {}) {
  const sourcePosts = options.includeProtected ? sortPostsByDate(posts) : getPublicPosts(posts);
  const currentCategory = resolveCategory(current);
  const currentTags = new Set(current.data.tags);

  return sourcePosts
    .filter((entry) => entry.id !== current.id)
    .map((entry) => {
      let score = 0;
      if (resolveCategory(entry) === currentCategory) score += 3;
      for (const tag of entry.data.tags) {
        if (currentTags.has(tag)) score += 2;
      }
      if (entry.data.featured) score += 1;
      return { entry, score };
    })
    .filter((item) => item.score > 0)
    .sort((left, right) => right.score - left.score || right.entry.data.pubDate.valueOf() - left.entry.data.pubDate.valueOf())
    .slice(0, limit)
    .map((item) => item.entry);
}
