import type { AppEnv, D1DatabaseLike } from './types';
import {
  ensureGestureTables, memoryBoostsStore, memoryFallbackStore,
  STARTER_PINNED_GESTURE_ROW as welcome, STARTER_PINNED_REPLY_ROWS as replies,
  STARTER_PINNED_BOOST_ROWS as boosts, type RawCommentRow, type RawBoostRow,
} from './gesture-shared.ts';

// Visibility is a decision, not a missing row. Never turn moderation or deletion into a restore.
function hidden(row: RawCommentRow) {
  return row.status === 'deleted' || row.status === 'flagged';
}

export function validLocalComment(row: RawCommentRow) {
  if (!row || typeof row.id !== 'string' || !row.id.trim()) return false;
  if (hidden(row)) return true;
  if (typeof row.post_slug !== 'string' || typeof row.message !== 'string' ||
      typeof row.author_name !== 'string' || typeof row.author_id !== 'string' ||
      typeof row.created_at !== 'string' || !Number.isFinite(Date.parse(row.created_at)) ||
      !['published', 'pinned'].includes(row.status)) return false;
  if (['parent_id', 'reply_to_id', 'ip_country', 'author_avatar', 'title', 'tag', 'quote_source', 'reactions']
    .some((key) => row[key as keyof RawCommentRow] != null && typeof row[key as keyof RawCommentRow] !== 'string')) return false;
  if (row.id !== welcome.id) return true;
  return row.post_slug === 'guestbook' && !row.parent_id && row.post_type === 'gesture' && !!row.message.trim();
}

export function validLocalBoost(row: RawBoostRow) {
  return row && typeof row.id === 'string' && !!row.id.trim() && typeof row.content === 'string' &&
    typeof row.user_id === 'string' && typeof row.author_name === 'string' &&
    (row.gesture_id == null || typeof row.gesture_id === 'string') &&
    typeof row.created_at === 'string' && Number.isFinite(Date.parse(row.created_at));
}

function ensureMemoryThread() {
  const root = memoryFallbackStore.get(welcome.id);
  if (root && hidden(root)) return;
  if (!root || !validLocalComment(root)) memoryFallbackStore.set(welcome.id, { ...welcome });
  else if (root.message !== welcome.message || root.author_id !== welcome.author_id) return;

  // Repair independent gaps even if the root survived. Never overwrite a user's edits or counters.
  for (const row of replies) {
    const current = memoryFallbackStore.get(row.id);
    if (!current || !validLocalComment(current)) memoryFallbackStore.set(row.id, { ...row });
  }
  for (const row of boosts) {
    const current = memoryBoostsStore.get(row.id);
    if (!current || !validLocalBoost(current)) memoryBoostsStore.set(row.id, { ...row });
  }
}

async function ensureLocalD1Thread(db: D1DatabaseLike) {
  await ensureGestureTables(db);
  // Check by ID, not by visibility: even a deleted row belongs to the database.
  if (await db.prepare('SELECT id FROM comments WHERE id = ?').bind(welcome.id).first()) return;

  // D1 batches are transactional. Keep the root last and check for it inside the transaction too:
  // a competing cold start that won the race makes the whole batch a no-op.
  const insert = (table: 'comments' | 'boosts', row: RawCommentRow | RawBoostRow) => {
    const columns = Object.keys(row);
    return db.prepare(`INSERT INTO ${table} (${columns.join(',')})
      SELECT ${columns.map(() => '?').join(',')} WHERE NOT EXISTS (SELECT 1 FROM comments WHERE id = ?)
      ON CONFLICT(id) DO NOTHING`).bind(...Object.values(row), welcome.id);
  };
  await db.batch([
    ...replies.map(row => insert('comments', row)),
    ...boosts.map(row => insert('boosts', row)),
    insert('comments', welcome),
  ]);
}

// Both endpoints enter here, including the first write before a page has been read. A missing DB
// binding alone is never permission to populate a production Worker with development data.
export async function ensureDevGuestbook(env: AppEnv) {
  if (env.IS_DEV !== 'true' || env.GUESTBOOK_SEED === 'off') return;
  if (env.DB) await ensureLocalD1Thread(env.DB);
  else ensureMemoryThread();
}
