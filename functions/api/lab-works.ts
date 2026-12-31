import { enforceRateLimit } from '../_lib/rate-limit.ts';
import type { AppEnv } from '../_lib/types.ts';
import {
  isLabWorkId, validateLabWork, validateLabWorkInput, validateLabWorkSummary,
  type LabWorkSummary,
} from '../../src/lib/lab-studio-data.ts';

const SUMMARY = 'id, kind, title, author, description, created_at AS createdAt';
const MAX_BYTES = 1536 * 1024; // Includes a 1 MiB GLB encoded as base64 and its metadata.
const METHODS = 'GET, POST, OPTIONS';
const LOOPBACK = /^http:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/;

export async function onRequest({ request, env }: { request: Request; env: AppEnv }): Promise<Response> {
  const url = new URL(request.url);
  const origin = request.headers.get('Origin');
  const headers = new Headers({ 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', Vary: 'Origin' });
  const reply = (data: unknown, status = 200) => Response.json(data, { status, headers });
  const fail = (status: number, error: string) => reply({ error }, status);
  const unavailable = () => fail(503, '社区作品服务暂时不可用。');
  const tooLarge = () => fail(413, '作品请求不能超过 1.5 MiB。');

  // studioApiUrl only uses a separate origin for HTTP loopback previews.
  if (origin !== null) {
    if (origin !== url.origin && !(LOOPBACK.test(origin) && LOOPBACK.test(url.origin))) {
      return fail(403, '不允许此请求来源。');
    }
    headers.set('Access-Control-Allow-Origin', origin);
  }
  if (request.method === 'OPTIONS') {
    headers.set('Access-Control-Allow-Methods', METHODS);
    headers.set('Access-Control-Allow-Headers', 'Content-Type');
    return new Response(null, { status: 204, headers });
  }
  const publishing = request.method === 'POST';
  if (!publishing && request.method !== 'GET') {
    headers.set('Allow', METHODS);
    return fail(405, '不支持此请求方法。');
  }
  const db = env.DB;
  if (!db?.prepare) return unavailable();
  const ids = url.searchParams.getAll('id');
  if (ids.length && (publishing || ids.length !== 1 || !isLabWorkId(ids[0]))) return fail(400, '作品 ID 无效。');
  if (publishing) {
    if (request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
      return fail(415, '请提交 application/json 格式的作品。');
    }
    if (Number(request.headers.get('Content-Length')) > MAX_BYTES) return tooLarge();
  }

  try {
    const rate = await enforceRateLimit({
      env, scope: 'ip',
      // Without a Cloudflare IP share the unknown bucket, ignoring client-supplied forwarding headers.
      request: request.headers.get('CF-Connecting-IP') ? request : new Request(request.url),
      ...(publishing ? { namespace: 'lab-works-write', limit: 6, windowSeconds: 600 }
        : { namespace: 'lab-works-read', limit: 60, windowSeconds: 60 }),
    });
    if (rate.used === 0) return unavailable(); // The shared limiter fails open on D1 errors.
    if (!rate.allowed) {
      headers.set('Retry-After', String(Math.max(1, rate.resetAt - Math.floor(Date.now() / 1000))));
      return fail(429, '请求过于频繁，请稍后重试。');
    }

    if (ids.length) {
      const row = await db.prepare(`SELECT ${SUMMARY}, payload_json FROM lab_works WHERE id = ? AND published = 1`)
        .bind(ids[0]).first<{ payload_json: string }>();
      if (!row) return fail(404, '作品不存在或已下架。');
      const work = validateLabWork({ ...row, payload: JSON.parse(row.payload_json) });
      return work.ok && work.data.id === ids[0] ? reply({ work: work.data }) : unavailable();
    }
    if (!publishing) {
      const list = await db.prepare(`SELECT ${SUMMARY} FROM lab_works WHERE published = 1 ORDER BY created_at DESC, id DESC LIMIT ?`)
        .bind(50).all();
      if (list.success === false || !Array.isArray(list.results)) return unavailable();
      const works: LabWorkSummary[] = [];
      for (const row of list.results) {
        const summary = validateLabWorkSummary(row);
        if (!summary.ok) return unavailable();
        works.push(summary.data);
      }
      return reply({ works });
    }

    let input;
    try {
      if (!request.body) return fail(400, '缺少作品数据。');
      const decoder = new TextDecoder('utf-8', { fatal: true });
      const reader = request.body.getReader();
      let bytes = 0, text = '';
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        bytes += value.byteLength;
        if (bytes > MAX_BYTES) {
          await reader.cancel();
          return tooLarge();
        }
        text += decoder.decode(value, { stream: true });
      }
      reader.releaseLock();
      input = validateLabWorkInput(JSON.parse(text + decoder.decode()));
    } catch {
      return fail(400, '作品数据须为有效的 UTF-8 JSON。');
    }
    if (input.ok === false) return fail(400, input.error);
    const { kind, title, author, description, payload } = input.data;
    // The composer expects the exact validated byline. Reject reserved names instead of rewriting them.
    const name = author.normalize('NFKC').toLowerCase().replace(/[\s_.\p{Cf}-]/gu, '');
    if (/^(admin|administrator|root|shijian)$|shijianus|站长|博主|管理员|官方/.test(name)) {
      return fail(403, '请更换署名，不能使用站点保留名称。');
    }
    const id = crypto.randomUUID();
    const createdAt = new Date().toISOString();
    const saved = await db.prepare(`INSERT INTO lab_works (id, kind, title, author, description, payload_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id`)
      .bind(id, kind, title, author, description, JSON.stringify(payload), createdAt).first<{ id: string }>();
    if (saved?.id !== id) return unavailable();
    return reply({ work: { id, kind, title, author, description, createdAt } }, 201);
  } catch {
    return unavailable();
  }
}
