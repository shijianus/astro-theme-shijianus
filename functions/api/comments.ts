import type { AppEnv } from '../_lib/types';
import { BOOST_LIMIT, isBoostLimit } from '../../src/lib/gesture-text.ts';
import { jsonResponse, optionsResponse, safeReadJson } from '../_lib/http.ts';
import { getUserBySessionToken } from '../_lib/auth-service.ts';
import { onRequest as onGestureRequest } from './gestures.ts';
import { ensureDevGuestbook } from '../_lib/guestbook-startup.ts';
import {
  ensureGestureTables,
  findComment,
  findScopedBoost,
  generateSecureId,
  mapRowToClientComment,
  memoryFallbackStore,
  resolveCountryInfo,
  resolveGestureOwnership,
  resolveGestureSession,
  type RawCommentRow,
} from '../_lib/gesture-shared.ts';

const ensureTable = ensureGestureTables;

function sanitizeTgHtml(str: string): string {
  return (str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

async function sendTelegramCommentNotification(
  env: AppEnv,
  data: {
    slug: string;
    authorName: string;
    message: string;
    ip: string;
    country: string;
    id: string;
    parentId?: string | null;
    postType: string;
    fromSite?: string;
  }
) {
  const token = env.TELEGRAM_BOT_TOKEN || (typeof process !== 'undefined' && process.env?.TELEGRAM_BOT_TOKEN);
  const chatId = env.TELEGRAM_CHAT_ID || (typeof process !== 'undefined' && process.env?.TELEGRAM_CHAT_ID);
  if (!token || !chatId) return;

  const isCrossSite = Boolean(data.fromSite);
  const typeIcon = isCrossSite
    ? '🌐 友邻串门评论'
    : (data.postType === 'boost' ? '🚀 Boost' : (data.parentId ? '💬 回复' : '💬 留言'));
  const countryInfo = resolveCountryInfo(data.country);

  const text = [
    `<b>博客新互动提醒 (${typeIcon})</b>`,
    `----------------------------------------`,
    data.fromSite ? `🌐 <b>友邻串门来源</b>: <code>${sanitizeTgHtml(data.fromSite)}</code>` : '',
    `📝 <b>动态/文章</b>: <code>/posts/${encodeURIComponent(data.slug)}/</code>`,
    `👤 <b>发言人</b>: <b>${sanitizeTgHtml(data.authorName)}</b>`,
    `💬 <b>内容</b>:\n${sanitizeTgHtml(data.message)}`,
    `🌍 <b>来源地</b>: ${countryInfo.flag} <code>${countryInfo.name}</code> (${sanitizeTgHtml(data.ip || 'Unknown')})`,
    `🆔 <b>编号</b>: <code>${sanitizeTgHtml(data.id)}</code>${data.parentId ? ` (父级: <code>${sanitizeTgHtml(data.parentId)}</code>)` : ''}`,
    `⏰ <b>时间</b>: <code>${new Date().toISOString()}</code>`,
    `----------------------------------------`,
  ].filter(Boolean).join('\n');

  try {
    await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text, parse_mode: 'HTML' }),
    });
  } catch (err) {
    console.error('[Comments] Telegram notify error:', err);
  }
}

export async function onRequest(context: {
  request: Request;
  env: AppEnv;
  waitUntil?: (promise: Promise<unknown>) => void;
}): Promise<Response> {
  const { request, env } = context;
  const method = request.method.toUpperCase();

  if (method === 'OPTIONS') {
    return optionsResponse(request, env);
  }

  const url = new URL(request.url);
  const { candidateToken, authUser, isAdmin, currentUserId } = await resolveGestureSession(request, env);

  // ----------------------------------------------------
  // GET: Fetch real comments for a post slug, OR user interaction feed & notifications
  // ----------------------------------------------------
  if (method === 'GET') {
    const ownership = await resolveGestureOwnership(authUser, candidateToken, isAdmin);
    const mapComment = (row: RawCommentRow, viewerId = currentUserId) => {
      const mapped = mapRowToClientComment(row, isAdmin, viewerId);
      if (row.post_slug !== 'guestbook') return mapped;
      const isOwn = ownership.ownsComment(row);
      return { ...mapped, isOwn, canManage: isAdmin || isOwn };
    };
    const actionParam = url.searchParams.get('action')?.toLowerCase();
    const isUserFeed = actionParam === 'user_feed' || url.searchParams.get('feed') === 'user';

    if (isUserFeed || (!url.searchParams.get('slug') && (url.searchParams.has('author_name') || url.searchParams.has('user_id')))) {
      const sessionToken = url.searchParams.get('session_token')?.trim() || candidateToken || '';

      // Strict Access Control: Notifications & user feed require authentication or visitor session
      if (!sessionToken && !isAdmin) {
        return jsonResponse(request, env, {
          ok: false,
          error: '查看互动与私信通知需要提供有效的会话令牌 (Unauthorized)',
          userComments: [],
          notifications: [],
        }, { status: 401 });
      }

      let authUser = sessionToken ? await getUserBySessionToken(sessionToken, env).catch(() => null) : null;

      // If not admin, restrict query scope exclusively to current authenticated user or visitor session
      let authorName = '';
      let authorId = '';
      let authorEmail = '';
      let effectiveSessionToken = sessionToken;

      if (isAdmin) {
        authorName = url.searchParams.get('author_name')?.trim() || '';
        authorId = url.searchParams.get('author_id')?.trim() || url.searchParams.get('user_id')?.trim() || '';
        authorEmail = url.searchParams.get('email')?.trim() || '';
      } else if (authUser) {
        authorId = authUser.id;
        authorEmail = authUser.email;
        authorName = authUser.name;
        effectiveSessionToken = sessionToken;
      } else {
        effectiveSessionToken = sessionToken;
      }

      if (!authorName && !authorId && !authorEmail && !effectiveSessionToken) {
        return jsonResponse(request, env, { ok: true, userComments: [], notifications: [] });
      }

      if (env.DB) {
        await ensureTable(env.DB);
        try {
          // 1. Fetch user's own comments from D1
          const myCommentsQuery = `
            SELECT id, post_slug, parent_id, reply_to_id, quote_id, quote_source, post_type, boost_limit, author_id, author_name, session_token,
                   author_avatar, author_website, author_role, message, ip, ip_country, ip_location,
                   show_location, likes_count, reactions, status, created_at, updated_at
            FROM comments
            WHERE status != 'deleted' AND (
              (? != '' AND author_name = ?) OR
              (? != '' AND author_id = ?) OR
              (? != '' AND author_email = ?) OR
              (? != '' AND session_token = ?)
            )
            ORDER BY created_at DESC
            LIMIT 30
          `;
          const myRes = await env.DB.prepare(myCommentsQuery)
            .bind(authorName, authorName, authorId, authorId, authorEmail, authorEmail, effectiveSessionToken, effectiveSessionToken)
            .all<RawCommentRow>();
          const userComments = (myRes.results || []).map((r) => mapComment(r, authorId || currentUserId));

          // 2. Fetch notifications: comments that reply to or quote user's comments
          // Note: Strictly exclude any operations performed by user themselves!
          const notifQuery = `
            SELECT c.id, c.post_slug, c.parent_id, c.quote_id, c.post_type, c.author_id, c.author_name,
                   c.author_avatar, c.author_role, c.message, c.likes_count, c.created_at,
                   p.message AS parent_message, p.author_name AS parent_author
            FROM comments c
            JOIN comments p ON (c.parent_id = p.id OR c.quote_id = p.id)
            WHERE c.status != 'deleted'
              AND c.author_name != p.author_name
              AND (c.author_id = '' OR p.author_id = '' OR c.author_id != p.author_id)
              AND (? = '' OR c.author_name != ?)
              AND (? = '' OR c.author_id != ?)
              AND (? = '' OR c.author_email != ?)
              AND (? = '' OR c.session_token != ?)
              AND (
                (? != '' AND p.author_name = ?) OR
                (? != '' AND p.author_id = ?) OR
                (? != '' AND p.author_email = ?) OR
                (? != '' AND p.session_token = ?)
              )
            ORDER BY c.created_at DESC
            LIMIT 30
          `;
          const notifRes = await env.DB.prepare(notifQuery)
            .bind(
              authorName, authorName,
              authorId, authorId,
              authorEmail, authorEmail,
              effectiveSessionToken, effectiveSessionToken,
              authorName, authorName,
              authorId, authorId,
              authorEmail, authorEmail,
              effectiveSessionToken, effectiveSessionToken
            )
            .all<any>();

          const notifications: any[] = [];
          for (const row of notifRes.results || []) {
            const isQuote = Boolean(row.quote_id);
            const isBoost = row.post_type === 'boost';
            notifications.push({
              id: `notif-${row.id}`,
              type: isBoost ? 'boost' : isQuote ? 'quote' : 'reply',
              title: isBoost
                ? `${row.author_name} 为你发送了 Boost ⚡`
                : isQuote
                ? `${row.author_name} 引用了你的留言 🔗`
                : `${row.author_name} 回复了你的留言 💬`,
              actorName: row.author_name,
              actorAvatar: row.author_avatar || '',
              actorRole: row.author_role || 'reader',
              message: row.message,
              postSlug: row.post_slug,
              commentId: row.id,
              createdAt: row.created_at,
              parentMessage: row.parent_message || '',
            });
          }

          // Also check likes on user's own comments - ONLY count reactions from OTHER users!
          for (const r of myRes.results || []) {
            let rxUsers: Record<string, string> = {};
            if (r.reactions) {
              try {
                rxUsers = JSON.parse(r.reactions)?.users || {};
              } catch {}
            }
            const otherReactors = Object.entries(rxUsers).filter(([uKey]) => {
              if (authorId && uKey === authorId) return false;
              if (r.author_id && uKey === r.author_id) return false;
              if (authorName && (uKey === authorName || uKey === `name-${authorName}`)) return false;
              return true;
            });
            const otherCount = otherReactors.length;
            if (otherCount > 0) {
              notifications.push({
                id: `like-${r.id}`,
                type: 'like',
                title: `你的留言收到了来自读者的 ${otherCount} 次点赞 👍`,
                actorName: '读者',
                actorAvatar: '',
                actorRole: 'reader',
                message: r.message,
                postSlug: r.post_slug,
                commentId: r.id,
                createdAt: r.updated_at || r.created_at,
              });
            }
          }

          notifications.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

          return jsonResponse(request, env, {
            ok: true,
            userComments,
            notifications: notifications.slice(0, 30),
          });
        } catch (dbErr: any) {
          console.error('[Comments] DB user_feed error:', dbErr);
          return jsonResponse(request, env, { ok: true, userComments: [], notifications: [] });
        }
      }

      // In-memory fallback (local dev)
      const allComments = Array.from(memoryFallbackStore.values()).filter((c) => c.status !== 'deleted');
      const matchedComments = allComments
        .filter((c) =>
          (authorName && c.author_name === authorName) ||
          (authorId && c.author_id === authorId) ||
          (authorEmail && c.author_email === authorEmail) ||
          (effectiveSessionToken && c.session_token === effectiveSessionToken)
        )
        .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
      const userComments = matchedComments.map((r) => mapComment(r, authorId || currentUserId));

      const myCommentIds = new Set(userComments.map((c) => c.id));
      const notifications: any[] = [];

      for (const c of allComments) {
        // Exclude operations performed by user themselves!
        if (authorName && c.author_name === authorName) continue;
        if (authorId && c.author_id === authorId) continue;
        if (authorEmail && c.author_email === authorEmail) continue;
        if (effectiveSessionToken && c.session_token === effectiveSessionToken) continue;

        if (c.parent_id && myCommentIds.has(c.parent_id)) {
          const parentComm = allComments.find((p) => p.id === c.parent_id);
          if (parentComm && (parentComm.author_name === c.author_name || (c.author_id && parentComm.author_id === c.author_id))) {
            continue;
          }
          notifications.push({
            id: `notif-${c.id}`,
            type: c.post_type === 'boost' ? 'boost' : 'reply',
            title: c.post_type === 'boost' ? `${c.author_name} 为你发送了 Boost ⚡` : `${c.author_name} 回复了你的留言 💬`,
            actorName: c.author_name,
            actorAvatar: c.author_avatar || '',
            actorRole: c.author_role || 'reader',
            message: c.message,
            postSlug: c.post_slug,
            commentId: c.id,
            createdAt: c.created_at,
          });
        } else if (c.quote_id && myCommentIds.has(c.quote_id)) {
          notifications.push({
            id: `notif-quote-${c.id}`,
            type: 'quote',
            title: `${c.author_name} 引用了你的留言 🔗`,
            actorName: c.author_name,
            actorAvatar: c.author_avatar || '',
            actorRole: c.author_role || 'reader',
            message: c.message,
            postSlug: c.post_slug,
            commentId: c.id,
            createdAt: c.created_at,
          });
        }
      }

      for (const r of matchedComments) {
        let rxUsers: Record<string, string> = {};
        if (r.reactions) {
          try {
            rxUsers = JSON.parse(r.reactions)?.users || {};
          } catch {}
        }
        const otherReactors = Object.entries(rxUsers).filter(([uKey]) => {
          if (authorId && uKey === authorId) return false;
          if (r.author_id && uKey === r.author_id) return false;
          if (authorName && (uKey === authorName || uKey === `name-${authorName}`)) return false;
          return true;
        });
        const otherCount = otherReactors.length;
        if (otherCount > 0) {
          notifications.push({
            id: `like-${r.id}`,
            type: 'like',
            title: `你的留言收到了来自读者的 ${otherCount} 次点赞 👍`,
            actorName: '读者',
            actorAvatar: '',
            actorRole: 'reader',
            message: r.message,
            postSlug: r.post_slug,
            commentId: r.id,
            createdAt: r.updated_at || r.created_at,
          });
        }
      }

      notifications.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

      return jsonResponse(request, env, {
        ok: true,
        userComments,
        notifications: notifications.slice(0, 30),
      });
    }

    if (url.searchParams.get('action') === 'moments_stats' || url.searchParams.get('type') === 'moments_stats') {
      if (env.DB) {
        await ensureTable(env.DB);
        const statsRes = await env.DB.prepare(`
          SELECT 
            post_slug,
            SUM(CASE WHEN post_type != 'moment_like' AND status != 'deleted' THEN 1 ELSE 0 END) as comment_count,
            SUM(CASE WHEN post_type = 'moment_like' AND status = 'published' THEN 1 ELSE 0 END) as likes_count
          FROM comments 
          WHERE post_slug LIKE 'moment_%'
          GROUP BY post_slug
        `).all<{ post_slug: string; comment_count: number; likes_count: number }>();

        const statsMap: Record<string, { commentCount: number; likesCount: number }> = {};
        for (const row of statsRes.results || []) {
          const rawId = row.post_slug.replace(/^moment_/, '');
          statsMap[rawId] = {
            commentCount: Number(row.comment_count || 0),
            likesCount: Number(row.likes_count || 0),
          };
        }
        return jsonResponse(request, env, { ok: true, stats: statsMap });
      }

      const statsMap: Record<string, { commentCount: number; likesCount: number }> = {};
      for (const item of memoryFallbackStore.values()) {
        if (!item.post_slug || !item.post_slug.startsWith('moment_')) continue;
        const rawId = item.post_slug.replace(/^moment_/, '');
        if (!statsMap[rawId]) statsMap[rawId] = { commentCount: 0, likesCount: 0 };
        if (item.post_type === 'moment_like' && item.status === 'published') {
          statsMap[rawId].likesCount++;
        } else if (item.status !== 'deleted') {
          statsMap[rawId].commentCount++;
        }
      }
      return jsonResponse(request, env, { ok: true, stats: statsMap });
    }

    const slug = url.searchParams.get('slug')?.trim();
    const sort = (url.searchParams.get('sort') || 'new').toLowerCase();
    const tagFilter = url.searchParams.get('tag')?.trim();
    const typeFilter = url.searchParams.get('type')?.trim();
    const limit = Math.min(Math.max(parseInt(url.searchParams.get('limit') || '100', 10), 1), 200);
    const offset = Math.max(parseInt(url.searchParams.get('offset') || '0', 10), 0);

    if (!slug) {
      return jsonResponse(request, env, { ok: false, error: 'Slug parameter is required' }, { status: 400 });
    }

    if (slug === 'guestbook') await ensureDevGuestbook(env);
    if (env.DB) {
      await ensureTable(env.DB);
      try {
        const orderClause = sort === 'hot'
          ? `ORDER BY CASE WHEN status = 'pinned' THEN 0 ELSE 1 END, likes_count DESC, created_at DESC`
          : `ORDER BY CASE WHEN status = 'pinned' THEN 0 ELSE 1 END, created_at DESC`;

        let whereClause = slug === 'guestbook'
          ? `WHERE post_slug = ? AND status IN ('published','pinned')`
          : `WHERE post_slug = ? AND status != 'deleted'`;
        const queryParams: any[] = [slug];

        if (tagFilter && tagFilter !== 'all') {
          whereClause += ` AND tag = ?`;
          queryParams.push(tagFilter);
        }
        if (typeFilter && typeFilter !== 'all') {
          whereClause += ` AND post_type = ?`;
          queryParams.push(typeFilter);
        }

        const query = `
          SELECT id, post_slug, parent_id, reply_to_id, quote_id, quote_source, post_type, tag, title, tags, boost_limit,
                 edit_count, views_count, author_id, author_name, session_token,
                 author_avatar, author_website, author_role, message, ip, ip_country, ip_location,
                 show_location, likes_count, reactions, status, created_at, updated_at
          FROM comments
          ${whereClause}
          ${orderClause}
          LIMIT ? OFFSET ?
        `;
        queryParams.push(limit, offset);

        const res = await env.DB.prepare(query).bind(...queryParams).all<RawCommentRow>();
        const rows = res.results || [];
        const isMoment = slug.startsWith('moment_');
        const commentRows = isMoment ? rows.filter((r) => r.post_type !== 'moment_like') : rows;
        const likerRows = isMoment ? rows.filter((r) => r.post_type === 'moment_like') : [];
        const likers = likerRows.map((r) => ({
          authorName: r.author_name,
          authorAvatar: r.author_avatar || `https://api.dicebear.com/7.x/identicon/svg?seed=${encodeURIComponent(r.author_name)}`,
        }));

        return jsonResponse(request, env, {
          ok: true,
          sort,
          comments: commentRows.map((row) => mapComment(row)),
          likesCount: isMoment ? likerRows.length : undefined,
          likers: isMoment ? likers : undefined,
        });
      } catch (dbErr: any) {
        console.error('[Comments] DB query error:', dbErr);
        if (slug === 'guestbook') {
          return jsonResponse(request, env, { ok: false, error: '留言板暂时无法读取' }, { status: 503 });
        }
        return jsonResponse(request, env, { ok: true, sort, comments: [] });
      }
    }

    // In-memory fallback
    const list = Array.from(memoryFallbackStore.values())
      .filter((c) => {
        if (c.post_slug !== slug || c.status === 'deleted') return false;
        if (slug === 'guestbook' && c.status !== 'published' && c.status !== 'pinned') return false;
        if (tagFilter && tagFilter !== 'all' && c.tag !== tagFilter) return false;
        if (typeFilter && typeFilter !== 'all' && c.post_type !== typeFilter) return false;
        return true;
      })
      .sort((a, b) => {
        if (a.status === 'pinned' && b.status !== 'pinned') return -1;
        if (b.status === 'pinned' && a.status !== 'pinned') return 1;
        if (sort === 'hot') {
          const diffLikes = (b.likes_count || 0) - (a.likes_count || 0);
          if (diffLikes !== 0) return diffLikes;
        }
        return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
      })
      .map((row) => mapComment(row));

    const isMoment = slug.startsWith('moment_');
    const commentRows = isMoment ? list.filter((r) => r.postType !== 'moment_like') : list;
    const likerRows = isMoment ? list.filter((r) => r.postType === 'moment_like') : [];
    const likers = likerRows.map((r) => ({
      authorName: r.authorName,
      authorAvatar: r.authorAvatar || `https://api.dicebear.com/7.x/identicon/svg?seed=${encodeURIComponent(r.authorName)}`,
    }));

    return jsonResponse(request, env, {
      ok: true,
      sort,
      comments: commentRows,
      likesCount: isMoment ? likerRows.length : undefined,
      likers: isMoment ? likers : undefined,
    });
  }

  // ----------------------------------------------------
  // POST / PUT / DELETE Actions
  // ----------------------------------------------------
  const payload = (await safeReadJson<any>(request)) || {};
  if ((payload.slug || url.searchParams.get('slug')) === 'guestbook') await ensureDevGuestbook(env);
  const action = (payload.action || url.searchParams.get('action') || (method === 'PUT' ? 'edit' : method === 'DELETE' ? 'delete' : 'create')).toLowerCase();
  const sessionToken = String(candidateToken || payload.sessionToken || '').trim();
  const clientIp =
    request.headers.get('cf-connecting-ip') ||
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    request.headers.get('x-real-ip') ||
    '127.0.0.1';
  let cfCountry = (
    request.headers.get('cf-ipcountry') ||
    request.headers.get('x-country-code') ||
    payload.clientCountry ||
    url.searchParams.get('country') ||
    'GLOBAL'
  ).toUpperCase();

  // 1. CREATE COMMENT / BOOST / EMOJI
  if (action === 'create') {
    const slug = (payload.slug || url.searchParams.get('slug') || '').trim();
    const rawMessage = (payload.message || '').trim();
    const postType = (
      payload.postType === 'boost' ? 'boost' :
      payload.postType === 'gesture' ? 'gesture' :
      payload.postType === 'emoji' ? 'emoji' :
      'comment'
    );
    const tag = (payload.tag || 'general').trim().slice(0, 32);
    const parentId = String(payload.parentId || payload.rootId || '').trim() || null;
    const replyToId = String(payload.replyToId || (slug === 'guestbook' && payload.gestureId) || '').trim() || null;
    const quoteId = String(payload.quoteId || (slug === 'guestbook' && !replyToId && payload.quote?.id) || '').trim() || null;
    if (parentId || replyToId || quoteId) {
      if (env.DB) await ensureTable(env.DB);
      const targetId = replyToId || quoteId || parentId!;
      const target = await findComment(env.DB, targetId);
      const parent = !parentId || parentId === targetId ? target : await findComment(env.DB, parentId);
      const quoted = quoteId && quoteId !== targetId ? await findComment(env.DB, quoteId) : null;
      const boost = target ? null : await findScopedBoost(env.DB, targetId);
      const isGuestbook = slug === 'guestbook' || boost || [target, parent, quoted].some(row => row?.post_slug === 'guestbook') ||
        (quoteId && quoteId !== targetId && !quoted && await findScopedBoost(env.DB, quoteId));
      if (isGuestbook) {
        // Preserve the public Boost no-reply policy; only scoped Boost rows are replyable.
        if ([target, parent, quoted].some(row => row?.post_type === 'boost')) {
          return jsonResponse(request, env, { ok: false, error: '公共 Boost 不支持跟帖回复，请发布 Gesture 展开讨论' }, { status: 400 });
        }
        if (slug !== 'guestbook') {
          return jsonResponse(request, env, { ok: false, error: '回复目标不在当前讨论中' }, { status: 400 });
        }
        if (payload.boostLimit !== undefined) {
          return jsonResponse(request, env, { ok: false, error: 'Boost 字数上限只能设置在主 Gesture 上' }, { status: 400 });
        }
        const scope = parent || target || (boost?.gesture_id ? await findComment(env.DB, boost.gesture_id) : null);
        const rootId = scope?.parent_id || scope?.id;
        if (!rootId || (parentId && !parent && parentId !== boost?.id) || (payload.rootId && String(payload.rootId).trim() !== rootId)) {
          return jsonResponse(request, env, { ok: false, error: '回复目标不在当前讨论中' }, { status: 400 });
        }
        const forwarded = await onGestureRequest({ ...context, request: new Request(url, {
          method: 'POST', headers: request.headers,
          body: JSON.stringify({ ...payload, action: postType === 'boost' ? 'publish' : 'reply', rootId,
            replyToId: targetId, quoteId, sessionToken }),
        }) });
        if (!forwarded.ok) return forwarded;
        const result = await forwarded.json() as any;
        return jsonResponse(request, env, { ...result, comment: result.subGesture || result.boost });
      }
    }
    let authUser: any = null;
    let authorRole: 'admin' | 'reader' | 'visitor' = 'visitor';
    if (isAdmin) {
      authorRole = 'admin';
    } else if (sessionToken) {
      authUser = await getUserBySessionToken(sessionToken, env);
      if (authUser) {
        authorRole = authUser.role === 'admin' ? 'admin' : 'reader';
      }
    }
    const isVisitor = authorRole === 'visitor';

    if (!slug) {
      return jsonResponse(request, env, { ok: false, error: '文章标识 (slug) 不能为空' }, { status: 400 });
    }
    if (!rawMessage || rawMessage.length < 1) {
      return jsonResponse(request, env, { ok: false, error: '内容不能为空' }, { status: 400 });
    }

    // Boost limit check: <= 30 characters
    if (postType === 'boost' && rawMessage.length > 30) {
      return jsonResponse(request, env, { ok: false, error: '🚀 Boost 瞬时微语不能超过 30 个字' }, { status: 400 });
    }
    // Gesture limit check: >= 8 characters
    if (postType === 'gesture' && rawMessage.length < 8) {
      return jsonResponse(request, env, { ok: false, error: '📝 Gesture 话题讨论内容至少需要 8 个字' }, { status: 400 });
    }
    if ((postType === 'comment' || postType === 'gesture') && rawMessage.length > 3000) {
      return jsonResponse(request, env, { ok: false, error: '留言内容不能超过 3000 字' }, { status: 400 });
    }

    const isDev = Boolean(env.IS_DEV || (typeof process !== 'undefined' && process.env?.NODE_ENV !== 'production' && !env.DB));

    // Anti-abuse & Rate limiting (1 hour window)
    if (!isAdmin && !isDev) {
      const oneHourAgo = Date.now() - 3600 * 1000;
      const maxComments = isVisitor ? 3 : 30;
      const maxBoosts = isVisitor ? 5 : 50;

      if (env.DB) {
        await ensureTable(env.DB);
        // A. Check for identical duplicate message in last 1 hour
        const dupRow = await env.DB.prepare(`
          SELECT id FROM comments
          WHERE ip = ? AND message = ? AND created_at > datetime('now', '-1 hour') AND status != 'deleted'
          LIMIT 1
        `).bind(clientIp, rawMessage).first();

        if (dupRow) {
          return jsonResponse(request, env, {
            ok: false,
            error: '请勿在1小时内重复发表完全相同的评论内容',
          }, { status: 400 });
        }

        // B. Rate limit: normal comments per 1 hour per IP
        if (postType === 'comment') {
          const countRow = await env.DB.prepare(`
            SELECT COUNT(*) as cnt FROM comments
            WHERE ip = ? AND post_type = 'comment' AND created_at > datetime('now', '-1 hour') AND status != 'deleted'
          `).bind(clientIp).first<{ cnt: number }>();

          if (countRow && countRow.cnt >= maxComments) {
            return jsonResponse(request, env, {
              ok: false,
              error: isVisitor
                ? '访客发言频率受限：1小时内最多发表 3 条评论，请稍后再试或登录账号'
                : '读者发言频率受限：1小时内最多发表 30 条评论，请稍后再试',
            }, { status: 429 });
          }
        }

        // C. Rate limit: Boosts per 1 hour per IP
        if (postType === 'boost') {
          const boostCountRow = await env.DB.prepare(`
            SELECT COUNT(*) as cnt FROM comments
            WHERE ip = ? AND post_type = 'boost' AND created_at > datetime('now', '-1 hour') AND status != 'deleted'
          `).bind(clientIp).first<{ cnt: number }>();

          if (boostCountRow && boostCountRow.cnt >= maxBoosts) {
            return jsonResponse(request, env, {
              ok: false,
              error: isVisitor
                ? '访客 Boost 频率受限：1小时内最多发表 5 次 Boost，请稍后再试'
                : '读者 Boost 频率受限：1小时内最多发表 50 次 Boost，请稍后再试',
            }, { status: 429 });
          }
        }
      } else {
        // Memory fallback rate limits
        const recentFromIp = Array.from(memoryFallbackStore.values()).filter(
          (c) => c.ip === clientIp && new Date(c.created_at).getTime() > oneHourAgo && c.status !== 'deleted'
        );
        const hasDup = recentFromIp.some((c) => c.message === rawMessage);
        if (hasDup) {
          return jsonResponse(request, env, { ok: false, error: '请勿在1小时内重复发表完全相同的评论内容' }, { status: 400 });
        }
        if (postType === 'comment' && recentFromIp.filter((c) => c.post_type === 'comment').length >= maxComments) {
          return jsonResponse(request, env, {
            ok: false,
            error: isVisitor ? '访客发言频率受限：1小时内最多发表 3 条评论，请稍后再试或登录账号' : '读者发言频率受限：1小时内最多发表 30 条评论，请稍后再试',
          }, { status: 429 });
        }
        if (postType === 'boost' && recentFromIp.filter((c) => c.post_type === 'boost').length >= maxBoosts) {
          return jsonResponse(request, env, {
            ok: false,
            error: isVisitor ? '访客 Boost 频率受限：1小时内最多发表 5 次 Boost，请稍后再试' : '读者 Boost 频率受限：1小时内最多发表 50 次 Boost，请稍后再试',
          }, { status: 429 });
        }
      }
    }

    const commentId = generateSecureId('cm', 8);
    const effectiveSessionToken = sessionToken || generateSecureId('st', 16);
    const rawAuthorName = (payload.authorName || (isVisitor ? '访客' : '用户')).trim().slice(0, 50);
    const RESERVED_NAMES = new Set(['shijianus', 'admin', 'administrator', '站长', '博主', 'shijian', 'root']);

    let authorName = rawAuthorName;
    let authorAvatar = (payload.authorAvatar || '').trim().slice(0, 500);
    let authorWebsite = (payload.authorWebsite || '').trim().slice(0, 300);
    let authorEmail = '';
    let authorId = generateSecureId('vis', 8);

    // Authenticated reader / admin: bind author fields authoritatively to authenticated profile
    if (authorRole === 'admin') {
      authorId = 'admin';
      authorEmail = env.ADMIN_EMAIL || '';
      authorName = 'shijianus';
      if (!authorAvatar) authorAvatar = '/media/shijianus/avatar.jpg';
    } else if (authUser) {
      authorId = authUser.id;
      authorEmail = authUser.email;
      authorName = authUser.name || authorName;
      if (!authorAvatar && authUser.avatar) authorAvatar = authUser.avatar;
      if (!authorWebsite && authUser.website) authorWebsite = authUser.website;
    } else {
      // Unauthenticated visitors CANNOT specify or forge authorEmail or authorId
      authorEmail = '';
      authorId = `vis_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
    }

    if (authorRole !== 'admin') {
      const lower = authorName.toLowerCase().replace(/[\s_\-\.]+/g, '');
      if (RESERVED_NAMES.has(lower) || lower.includes('shijianus') || lower.includes('站长') || lower.includes('博主')) {
        authorName = isVisitor ? '访客' : '读者';
      }
    }

    if (authorRole === 'admin') {
      if (!authorAvatar) {
        authorAvatar = '/media/shijianus/avatar.jpg';
      }
    } else {
      // Non-admin users cannot copy the official admin avatar
      if (authorAvatar.includes('shijianus/avatar.jpg')) {
        authorAvatar = '';
      }
    }

    // Protocol whitelist: strictly only http:// and https:// allowed
    if (authorWebsite && !/^https?:\/\//i.test(authorWebsite)) {
      authorWebsite = '';
    }
    const isRootGesture = slug === 'guestbook' && postType === 'gesture' && !parentId;
    if (payload.boostLimit !== undefined && (!isRootGesture || !isBoostLimit(payload.boostLimit))) {
      return jsonResponse(request, env, { ok: false, error: 'Boost 字数上限须为 8–32 的整数，并且只能设置在主 Gesture 上' }, { status: 400 });
    }
    const boostLimit = isRootGesture ? payload.boostLimit ?? BOOST_LIMIT : null;
    if (parentId) {
      let parentPostType: string | null = null;
      if (env.DB) {
        const parentRow = await env.DB.prepare('SELECT id, post_type FROM comments WHERE id = ?').bind(parentId).first<{ id: string; post_type: string }>();
        parentPostType = parentRow?.post_type || null;
      } else {
        const memParent = memoryFallbackStore.get(parentId);
        parentPostType = memParent?.post_type || null;
      }
      if (parentPostType === 'boost') {
        return jsonResponse(request, env, {
          ok: false,
          error: '🚀 Boost 属于瞬时微语，默认不支持跟帖回复。欢迎发布 Gesture 话题展开讨论！',
        }, { status: 400 });
      }
    }

    const fromSite = String(payload.from_site || payload.fromSite || request.headers.get('X-From-Site') || '').trim();
    if (fromSite && !authorWebsite) {
      authorWebsite = fromSite;
    }

    const quoteSource = payload.quote ? JSON.stringify(payload.quote).slice(0, 500) : '';
    const titleVal = payload.title ? String(payload.title).trim().slice(0, 120) : null;
    const tagsJson = Array.isArray(payload.tags) ? JSON.stringify(payload.tags.slice(0, 5)) : '[]';
    // Visitors are forced to show location (1), registered users can toggle
    const showLocation = isVisitor ? 1 : (payload.showLocation === false ? 0 : 1);
    const countryInfo = resolveCountryInfo(cfCountry);
    const ipLocation = countryInfo.name;
    const userAgent = request.headers.get('user-agent') || '';
    const nowIso = new Date().toISOString();

    const newRecord: RawCommentRow = {
      id: commentId,
      post_slug: slug,
      parent_id: parentId,
      reply_to_id: replyToId,
      quote_id: quoteId,
      quote_source: quoteSource,
      post_type: postType,
      tag: tag,
      title: titleVal,
      boost_limit: boostLimit,
      tags: tagsJson,
      edit_count: 0,
      views_count: 0,
      author_id: authorId,
      author_name: authorName,
      author_email: authorEmail,
      author_avatar: authorAvatar,
      author_website: authorWebsite,
      author_role: authorRole,
      message: rawMessage,
      session_token: effectiveSessionToken,
      ip: clientIp,
      ip_country: cfCountry,
      ip_location: ipLocation,
      show_location: showLocation,
      user_agent: userAgent,
      likes_count: 0,
      reactions: '{}',
      status: 'published',
      created_at: nowIso,
      updated_at: nowIso,
    };

    if (env.DB) {
      await ensureTable(env.DB);
      try {
        await env.DB.prepare(`
          INSERT INTO comments (
            id, post_slug, parent_id, reply_to_id, quote_id, quote_source, post_type, tag, title, tags, boost_limit,
            edit_count, views_count, author_id, author_name,
            author_email, author_avatar, author_website, author_role, message, session_token,
            ip, ip_country, ip_location, show_location, user_agent, likes_count, reactions, status, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, '{}', 'published', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
        `).bind(
          commentId, slug, parentId, replyToId, quoteId, quoteSource, postType, tag, titleVal, tagsJson, boostLimit, authorId, authorName,
          authorEmail, authorAvatar, authorWebsite, authorRole, rawMessage, effectiveSessionToken,
          clientIp, cfCountry, ipLocation, showLocation, userAgent
        ).run();
      } catch (insertErr: any) {
        console.error('[Comments] DB Insert error:', insertErr);
        return jsonResponse(request, env, { ok: false, error: '评论保存失败' }, { status: 500 });
      }
    } else {
      memoryFallbackStore.set(commentId, newRecord);
      env.saveDevStore?.('comments');
    }

    // Telegram notification in background
    const bgTask = sendTelegramCommentNotification(env, {
      slug,
      authorName,
      message: rawMessage,
      ip: clientIp,
      country: cfCountry,
      id: commentId,
      parentId,
      postType,
      fromSite,
    });
    if (typeof context.waitUntil === 'function') {
      context.waitUntil(bgTask);
    }

    return jsonResponse(request, env, {
      ok: true,
      comment: { ...mapRowToClientComment(newRecord, false), ...(slug === 'guestbook' ? { isOwn: true, canManage: true } : {}) },
      sessionToken: effectiveSessionToken,
    });
  }

  // 2. EDIT COMMENT (Strict session verification)
  if (action === 'edit') {
    const id = (payload.id || url.searchParams.get('id') || '').trim();
    const message = (payload.message || '').trim();

    if (!id) {
      return jsonResponse(request, env, { ok: false, error: '缺少评论 ID' }, { status: 400 });
    }
    if (!message || message.length < 1) {
      return jsonResponse(request, env, { ok: false, error: '修改后的评论内容不能为空' }, { status: 400 });
    }
    if (message.length > 1000) {
      return jsonResponse(request, env, { ok: false, error: '评论内容不能超过 1000 字' }, { status: 400 });
    }

    let isSessionAdmin = false;
    let editAuthUser: any = null;
    if (sessionToken) {
      try {
        editAuthUser = await getUserBySessionToken(sessionToken, env);
        if (editAuthUser && editAuthUser.role === 'admin') {
          isSessionAdmin = true;
        }
      } catch {}
    }
    const isAuthorizedAdmin = Boolean(isAdmin || (env.ADMIN_TOKEN && candidateToken === env.ADMIN_TOKEN) || isSessionAdmin);

    if (env.DB) {
      await ensureTable(env.DB);
      const row = await env.DB.prepare(`SELECT * FROM comments WHERE id = ?`).bind(id).first<RawCommentRow>();
      if (!row || row.status === 'deleted') {
        return jsonResponse(request, env, { ok: false, error: '评论不存在或已被删除' }, { status: 404 });
      }

      const isOwner = Boolean(
        (sessionToken && row.session_token === sessionToken) ||
        (editAuthUser && row.author_id && editAuthUser.id === row.author_id)
      );
      if (!isOwner && !isAuthorizedAdmin) {
        return jsonResponse(request, env, { ok: false, error: '无权修改此评论或访客会话已失效（无法验证身份）' }, { status: 403 });
      }

      await env.DB.prepare(`
        UPDATE comments SET message = ?, edit_count = COALESCE(edit_count, 0) + 1, updated_at = CURRENT_TIMESTAMP WHERE id = ?
      `).bind(message, id).run();

      return jsonResponse(request, env, { ok: true, message: '评论修改成功' });
    }

    const item = memoryFallbackStore.get(id);
    if (!item || item.status === 'deleted') {
      return jsonResponse(request, env, { ok: false, error: '评论不存在' }, { status: 404 });
    }
    const isOwner = Boolean(
      (sessionToken && item.session_token === sessionToken) ||
      (editAuthUser && item.author_id && editAuthUser.id === item.author_id)
    );
    if (!isOwner && !isAuthorizedAdmin) {
      return jsonResponse(request, env, { ok: false, error: '无权修改此评论或访客会话已失效' }, { status: 403 });
    }
    item.message = message;
    item.edit_count = Number(item.edit_count || 0) + 1;
    item.updated_at = new Date().toISOString();
    env.saveDevStore?.('comments');
    return jsonResponse(request, env, { ok: true, message: '评论修改成功' });
  }

  // 3. DELETE COMMENT (Strict session verification)
  if (action === 'delete') {
    const id = (payload.id || url.searchParams.get('id') || '').trim();
    if (!id) {
      return jsonResponse(request, env, { ok: false, error: '缺少评论 ID' }, { status: 400 });
    }

    let isSessionAdmin = false;
    let delAuthUser: any = null;
    if (sessionToken) {
      try {
        delAuthUser = await getUserBySessionToken(sessionToken, env);
        if (delAuthUser && delAuthUser.role === 'admin') {
          isSessionAdmin = true;
        }
      } catch {}
    }
    const isAuthorizedAdmin = Boolean(isAdmin || (env.ADMIN_TOKEN && candidateToken === env.ADMIN_TOKEN) || isSessionAdmin);

    if (env.DB) {
      await ensureTable(env.DB);
      const row = await env.DB.prepare(`SELECT * FROM comments WHERE id = ?`).bind(id).first<RawCommentRow>();
      if (!row || row.status === 'deleted') {
        return jsonResponse(request, env, { ok: false, error: '评论不存在或已删除' }, { status: 404 });
      }

      const isOwner = Boolean(
        (sessionToken && row.session_token === sessionToken) ||
        (delAuthUser && row.author_id && delAuthUser.id === row.author_id)
      );
      if (!isOwner && !isAuthorizedAdmin) {
        return jsonResponse(request, env, { ok: false, error: '无权删除此评论或访客会话已失效' }, { status: 403 });
      }

      await env.DB.prepare(`
        UPDATE comments SET status = 'deleted', updated_at = CURRENT_TIMESTAMP WHERE id = ?
      `).bind(id).run();

      return jsonResponse(request, env, { ok: true, message: '评论已删除' });
    }

    const item = memoryFallbackStore.get(id);
    if (!item || item.status === 'deleted') {
      return jsonResponse(request, env, { ok: false, error: '评论不存在' }, { status: 404 });
    }
    const isOwner = Boolean(
      (sessionToken && item.session_token === sessionToken) ||
      (delAuthUser && item.author_id && delAuthUser.id === item.author_id)
    );
    if (!isOwner && !isAuthorizedAdmin) {
      return jsonResponse(request, env, { ok: false, error: '无权删除此评论' }, { status: 403 });
    }
    item.status = 'deleted';
    env.saveDevStore?.('comments');
    return jsonResponse(request, env, { ok: true, message: '评论已删除' });
  }

  // 3.5 说说点赞/取消点赞 (真实写入与持久化至 Cloudflare D1 数据库)
  if (action === 'moment_like' || (action === 'like' && String(payload.slug || payload.id || '').startsWith('moment_'))) {
    const rawMomentSlug = String(payload.slug || payload.id || '').trim();
    const momentSlug = rawMomentSlug.startsWith('moment_') ? rawMomentSlug : `moment_${rawMomentSlug}`;
    const authUser = sessionToken ? await getUserBySessionToken(sessionToken, env) : null;

    const authorName = String(authUser?.name || payload.author_name || payload.authorName || '热心博友').trim().slice(0, 40);
    const authorAvatar = String(authUser?.avatar || payload.author_avatar || payload.authorAvatar || '').trim();
    const likerIdentifier = authUser ? authUser.id : `${authorName}_${clientIp}`;
    const simpleHash = Math.abs(likerIdentifier.split('').reduce((a, b) => ((a << 5) - a) + b.charCodeAt(0), 0)).toString(36);
    const likeRecordId = `mlike_${momentSlug}_${simpleHash}`;

    if (env.DB) {
      await ensureTable(env.DB);
      const existing = await env.DB.prepare(
        `SELECT id FROM comments WHERE id = ? AND post_type = 'moment_like'`
      ).bind(likeRecordId).first();

      let isLiked = false;
      if (existing) {
        await env.DB.prepare(`DELETE FROM comments WHERE id = ?`).bind(likeRecordId).run();
        isLiked = false;
      } else {
        await env.DB.prepare(`
          INSERT INTO comments (id, post_slug, post_type, author_id, author_name, author_avatar, message, status, likes_count, ip, created_at)
          VALUES (?, ?, 'moment_like', ?, ?, ?, '👍 点赞了说说', 'published', 1, ?, CURRENT_TIMESTAMP)
        `).bind(likeRecordId, momentSlug, likerIdentifier, authorName, authorAvatar, clientIp).run();
        isLiked = true;
      }

      const countRow = await env.DB.prepare(
        `SELECT COUNT(*) as count FROM comments WHERE post_slug = ? AND post_type = 'moment_like' AND status = 'published'`
      ).bind(momentSlug).first<{ count: number }>();
      const realLikesCount = countRow?.count ?? 0;

      const likersRows = await env.DB.prepare(`
        SELECT author_name, author_avatar FROM comments 
        WHERE post_slug = ? AND post_type = 'moment_like' AND status = 'published'
        ORDER BY created_at DESC LIMIT 10
      `).bind(momentSlug).all<{ author_name: string; author_avatar: string }>();

      const realLikers = (likersRows.results || []).map((r) => ({
        authorName: r.author_name,
        authorAvatar: r.author_avatar || `https://api.dicebear.com/7.x/identicon/svg?seed=${encodeURIComponent(r.author_name)}`,
      }));

      return jsonResponse(request, env, {
        ok: true,
        liked: isLiked,
        likesCount: realLikesCount,
        likers: realLikers,
        message: isLiked ? '点赞已记录至数据库！❤️' : '已取消点赞',
      });
    }

    // In-memory fallback
    const existing = memoryFallbackStore.get(likeRecordId);
    let isLiked = false;
    if (existing) {
      memoryFallbackStore.delete(likeRecordId);
      isLiked = false;
    } else {
      memoryFallbackStore.set(likeRecordId, {
        id: likeRecordId,
        post_slug: momentSlug,
        post_type: 'moment_like',
        author_id: likerIdentifier,
        author_name: authorName,
        author_avatar: authorAvatar,
        message: '👍 点赞了说说',
        status: 'published',
        likes_count: 1,
        created_at: new Date().toISOString(),
      } as any);
      isLiked = true;
    }
    env.saveDevStore?.('comments');

    const total = Array.from(memoryFallbackStore.values()).filter(
      (c) => c.post_slug === momentSlug && c.post_type === 'moment_like' && c.status === 'published'
    ).length;

    const memoryLikers = Array.from(memoryFallbackStore.values())
      .filter((c) => c.post_slug === momentSlug && c.post_type === 'moment_like' && c.status === 'published')
      .slice(-10)
      .map((c) => ({
        authorName: c.author_name,
        authorAvatar: c.author_avatar || `https://api.dicebear.com/7.x/identicon/svg?seed=${encodeURIComponent(c.author_name)}`,
      }));

    return jsonResponse(request, env, {
      ok: true,
      liked: isLiked,
      likesCount: total,
      likers: memoryLikers,
      message: isLiked ? '点赞已记录至数据库！❤️' : '已取消点赞',
    });
  }

  // 4. LIKE / REACTION (Strictly verify session/admin token; visitors rejected)
  if (action === 'like' || action === 'reaction') {
    const id = (payload.id || url.searchParams.get('id') || '').trim();
    if (!id) {
      return jsonResponse(request, env, { ok: false, error: '缺少评论 ID' }, { status: 400 });
    }

    const authUser = sessionToken ? await getUserBySessionToken(sessionToken, env) : null;
    const isAuthorized = Boolean(authUser || isAdmin);

    if (!isAuthorized) {
      return jsonResponse(request, env, {
        ok: false,
        error: '访客无点赞权限，仅注册/登录用户可点赞或进行表情互动，请先登录账号',
      }, { status: 403 });
    }

    const ownership = await resolveGestureOwnership(authUser, sessionToken, isAdmin);
    const effectiveUserId = authUser?.id || (isAdmin ? 'admin' : '');
    if (!effectiveUserId) {
      return jsonResponse(request, env, { ok: false, error: '无法识别互动用户身份' }, { status: 400 });
    }

    const targetEmoji = (payload.emoji || '👍').trim();

    if (env.DB) {
      await ensureTable(env.DB);
      let success = false;
      let finalTotalLikes = 0;
      let finalRxData: any = null;
      let finalUserEmoji: string | null = null;

      for (let attempt = 0; attempt < 5; attempt++) {
        const row = await env.DB.prepare(
          `SELECT * FROM comments WHERE id = ?`
        ).bind(id).first<RawCommentRow>();

        if (!row) {
          return jsonResponse(request, env, { ok: false, error: '评论不存在' }, { status: 404 });
        }
        if (row.post_slug === 'guestbook' && ownership.ownsComment(row)) {
          return jsonResponse(request, env, { ok: false, error: '不能对自己的 Gesture 发送 Pulse' }, { status: 403 });
        }

        const currentReactionsRaw = row.reactions ?? '';
        let rxData: { summary: Record<string, number>; users: Record<string, string> } = {
          summary: {},
          users: {},
        };

        if (row.reactions) {
          try {
            const p = JSON.parse(row.reactions);
            if (p && typeof p === 'object') {
              rxData = {
                summary: p.summary || {},
                users: p.users || {},
              };
            }
          } catch {}
        }

        if (Object.keys(rxData.summary).length === 0 && (row.likes_count || 0) > 0) {
          rxData.summary['👍'] = row.likes_count;
        }

        const existingUserEmoji = rxData.users[effectiveUserId];
        let newUserEmoji: string | null = null;

        if (existingUserEmoji === targetEmoji) {
          // 用户再次点击相同表情 -> 取消表达
          delete rxData.users[effectiveUserId];
          rxData.summary[targetEmoji] = Math.max(0, (rxData.summary[targetEmoji] || 1) - 1);
          if (rxData.summary[targetEmoji] === 0) {
            delete rxData.summary[targetEmoji];
          }
        } else {
          // 用户切换表情或首次表达
          if (existingUserEmoji && rxData.summary[existingUserEmoji]) {
            rxData.summary[existingUserEmoji] = Math.max(0, rxData.summary[existingUserEmoji] - 1);
            if (rxData.summary[existingUserEmoji] === 0) {
              delete rxData.summary[existingUserEmoji];
            }
          }
          rxData.users[effectiveUserId] = targetEmoji;
          rxData.summary[targetEmoji] = (rxData.summary[targetEmoji] || 0) + 1;
          newUserEmoji = targetEmoji;
        }

        const newTotalLikes = Object.values(rxData.summary).reduce((a, b) => a + b, 0);
        const rxJson = JSON.stringify(rxData);

        // Optimistic concurrency control: update ONLY IF reactions hasn't changed since SELECT
        const updateRes = await env.DB.prepare(`
          UPDATE comments 
          SET likes_count = ?, reactions = ?, updated_at = CURRENT_TIMESTAMP 
          WHERE id = ? AND (reactions = ? OR (reactions IS NULL AND ? = ''))
        `).bind(newTotalLikes, rxJson, id, currentReactionsRaw, currentReactionsRaw).run();

        const changes = updateRes?.meta?.changes ?? (updateRes as any)?.changes;
        if (changes === undefined || changes > 0) {
          success = true;
          finalTotalLikes = newTotalLikes;
          finalRxData = rxData;
          finalUserEmoji = newUserEmoji;
          break;
        }

        // Concurrency collision detected: short backoff jitter before retry
        await new Promise((resolve) => setTimeout(resolve, Math.random() * 20 + 10));
      }

      if (!success) {
        return jsonResponse(request, env, { ok: false, error: '互动过于频繁或并发冲突，请稍后重试' }, { status: 409 });
      }

      const clientRxData = isAdmin ? finalRxData : {
        summary: finalRxData.summary,
        users: finalUserEmoji ? { [effectiveUserId]: finalUserEmoji } : {},
      };

      return jsonResponse(request, env, {
        ok: true,
        likesCount: finalTotalLikes,
        reactions: clientRxData,
        userReaction: finalUserEmoji,
      });
    }

    // In-memory fallback for local dev
    const item = memoryFallbackStore.get(id);
    if (!item) {
      return jsonResponse(request, env, { ok: false, error: '评论不存在' }, { status: 404 });
    }
    if (item.post_slug === 'guestbook' && ownership.ownsComment(item)) {
      return jsonResponse(request, env, { ok: false, error: '不能对自己的 Gesture 发送 Pulse' }, { status: 403 });
    }

    let rxData: { summary: Record<string, number>; users: Record<string, string> } = {
      summary: {},
      users: {},
    };

    if (item.reactions) {
      try {
        const p = JSON.parse(item.reactions);
        if (p && typeof p === 'object') {
          rxData = {
            summary: p.summary || {},
            users: p.users || {},
          };
        }
      } catch {}
    }

    if (Object.keys(rxData.summary).length === 0 && (item.likes_count || 0) > 0) {
      rxData.summary['👍'] = item.likes_count;
    }

    const existingUserEmoji = rxData.users[effectiveUserId];
    let newUserEmoji: string | null = null;

    if (existingUserEmoji === targetEmoji) {
      delete rxData.users[effectiveUserId];
      rxData.summary[targetEmoji] = Math.max(0, (rxData.summary[targetEmoji] || 1) - 1);
      if (rxData.summary[targetEmoji] === 0) delete rxData.summary[targetEmoji];
    } else {
      if (existingUserEmoji && rxData.summary[existingUserEmoji]) {
        rxData.summary[existingUserEmoji] = Math.max(0, rxData.summary[existingUserEmoji] - 1);
        if (rxData.summary[existingUserEmoji] === 0) delete rxData.summary[existingUserEmoji];
      }
      rxData.users[effectiveUserId] = targetEmoji;
      rxData.summary[targetEmoji] = (rxData.summary[targetEmoji] || 0) + 1;
      newUserEmoji = targetEmoji;
    }

    const newTotalLikes = Object.values(rxData.summary).reduce((a, b) => a + b, 0);
    item.likes_count = newTotalLikes;
    item.reactions = JSON.stringify(rxData);
    env.saveDevStore?.('comments');

    const clientRxData = isAdmin ? rxData : {
      summary: rxData.summary,
      users: newUserEmoji ? { [effectiveUserId]: newUserEmoji } : {},
    };

    return jsonResponse(request, env, {
      ok: true,
      likesCount: newTotalLikes,
      reactions: clientRxData,
      userReaction: newUserEmoji,
    });
  }

  return jsonResponse(request, env, { ok: false, error: 'Unsupported action' }, { status: 400 });
}
