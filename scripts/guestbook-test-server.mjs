import { build } from 'esbuild';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';

const mime = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.glb': 'model/gltf-binary',
  '.wasm': 'application/wasm',
};

export async function seedWelcome({ db, add }) {
  const source = JSON.parse(await readFile(
    new URL('../reports/gesture-reading-v2/baseline/welcome-source.json', import.meta.url), 'utf8',
  ));
  for (const n of [source.gesture, ...source.subGestures]) {
    await add(n.id, n.message, {
      title: n.title, tags: JSON.stringify(n.tags), tag: n.tag, parent_id: n.parentId,
      reply_to_id: n.replyToId, quote_id: n.quoteId, quote_source: n.quote ? JSON.stringify(n.quote) : null,
      author_id: n.authorId, author_name: n.authorName, author_avatar: n.authorAvatar, author_role: n.authorRole,
      likes_count: n.likesCount, reactions: JSON.stringify(n.reactions), status: n.status,
      views_count: n.viewsCount, edit_count: n.editCount, created_at: n.createdAt, updated_at: n.updatedAt,
    });
  }
  for (const b of Object.values(source.boostsByGestureId).flat()) {
    await db.prepare('INSERT INTO boosts(id,gesture_id,user_id,author_name,author_avatar,content,created_at) VALUES (?,?,?,?,?,?,?)')
      .bind(b.id, b.gestureId, b.userId, b.authorName, b.authorAvatar || '', b.content, b.createdAt).run();
  }
}

export async function withGuestbookServer(run, {
  directory = process.env.GESTURE_DIST || 'dist', port = process.env.GESTURE_PORT || 0, setup,
} = {}) {
  const dist = resolve(directory);
  await stat(resolve(dist, 'guestbook/index.html'));
  const bundle = await build({
    stdin: {
      contents: `
        import { onRequest as comments } from './functions/api/comments.ts';
        import { onRequest as gestures } from './functions/api/gestures.ts';
        import { onRequest as upload } from './functions/api/upload-image.ts';
        const images = new Map();
        export default {
          async fetch(request, env) {
            const path = new URL(request.url).pathname;
            if (path.startsWith('/api/local-image/')) {
              const file = images.get(path);
              return file ? new Response(file, { headers: { 'Content-Type': file.type, 'X-Content-Type-Options': 'nosniff' } })
                : new Response(null, { status: 404 });
            }
            if (path === '/api/upload-image') {
              const checked = await upload({ request: request.clone(), env });
              if (!checked.ok || request.method !== 'POST') return checked;
              const result = await checked.json();
              if (!result.ok) return Response.json(result);
              const url = '/api/local-image/' + crypto.randomUUID();
              images.set(url, (await request.formData()).get('file'));
              return Response.json({ ...result, url });
            }
            return (path === '/api/gestures' ? gestures : comments)({request, env});
          }
        };
      `,
      resolveDir: process.cwd(),
    },
    bundle: true,
    format: 'esm',
    write: false,
  });
  const worker = new Miniflare(
    convertV4MiniflareOptions({
      modules: true,
      script: bundle.outputFiles[0].text,
      compatibilityDate: '2026-04-27',
      d1Databases: ['DB'],
      // Each fixture owns its data, including tests that require a genuinely empty D1.
      bindings: { IS_DEV: 'true', GUESTBOOK_SEED: 'off' },
    }),
  );
  let server;
  try {
    const db = await worker.getD1Database('DB');
    await worker.dispatchFetch('http://test.local/api/gestures?id=missing&trackView=0');
    const add = async (id, message, options = {}) => {
      const defaults = {
        id,
        post_slug: 'guestbook',
        parent_id: null,
        post_type: 'gesture',
        tag: 'chat',
        author_id: 'reader_1',
        author_name: '青禾',
        author_role: 'reader',
        message,
        created_at: '2026-08-08T09:00:00Z',
        updated_at: '2026-08-08T09:00:00Z',
        ...options,
      };
      const keys = Object.keys(defaults);
      return db
        .prepare(
          'INSERT INTO comments (' + keys.join(',') + ') VALUES (' + keys.map(() => '?').join(',') + ')',
        )
        .bind(...Object.values(defaults))
        .run();
    };
    await setup?.({ db, add });
    server = createServer(async (req, res) => {
      try {
        const url = new URL(req.url, 'http://127.0.0.1:' + server.address().port);
        if (['/api/comments', '/api/gestures', '/api/upload-image'].includes(url.pathname) ||
            url.pathname.startsWith('/api/local-image/')) {
          const chunks = [];
          for await (const chunk of req) chunks.push(chunk);
          const r = await worker.dispatchFetch(url.href, {
            method: req.method,
            headers: req.headers,
            body: chunks.length ? Buffer.concat(chunks) : undefined,
          });
          res.writeHead(r.status, Object.fromEntries(r.headers));
          res.end(Buffer.from(await r.arrayBuffer()));
          return;
        }
        let path = resolve(dist, '.' + decodeURIComponent(url.pathname));
        if (path !== dist && !path.startsWith(dist + sep)) {
          res.writeHead(404).end();
          return;
        }
        if ((await stat(path)).isDirectory()) path = resolve(path, 'index.html');
        const buffer = await readFile(path);
        res.writeHead(200, {
          'content-type': mime[extname(path)] || 'application/octet-stream',
          'cache-control': 'no-store',
        }).end(buffer);
      } catch {
        res.writeHead(404).end();
      }
    });
    await new Promise((done, reject) => {
      server.once('error', reject);
      server.listen(Number(port), '127.0.0.1', done);
    });
    const base = 'http://127.0.0.1:' + server.address().port;
    await run({ db, base, add });
  } finally {
    if (server?.listening) {
      server.closeAllConnections();
      await new Promise((done) => server.close(done));
    }
    await worker.dispose();
  }
}

export async function withGuestbook(test) {
  const { chromium } = await import('@playwright/test');
  await withGuestbookServer(async ({ db, base, add }) => {
    const browser = await chromium.launch();
    try {
      const ctx = await browser.newContext({
        viewport: { width: 1440, height: 900 },
        permissions: ['clipboard-read', 'clipboard-write'],
      });
      await ctx.route('**/*', (route) =>
        new URL(route.request().url()).origin === base ? route.continue() : route.abort(),
      );
      const page = await ctx.newPage();
      page.setDefaultTimeout(7000);
      page.setDefaultNavigationTimeout(30000);
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('console', (entry) => {
        if (entry.type() === 'error' && /hydrat|Minified React error/i.test(entry.text()))
          errors.push(entry.text());
      });
      await test({ db, page, ctx, base, add, errors });
    } finally {
      await browser.close();
    }
  });
}
export const sizes = [
  [1920, 1080],
  [1440, 900],
  [1280, 800],
  [1024, 768],
  [768, 1024],
  [390, 844],
  [360, 800],
];
