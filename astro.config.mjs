// @ts-check
import { defineConfig } from 'astro/config';
import { fileURLToPath } from 'node:url';

import react from '@astrojs/react';
import node from '@astrojs/node';
import tailwindcssVite from '@tailwindcss/vite'; // Renamed to avoid conflict with postcss plugin
import mdx from '@astrojs/mdx';
import remarkGfm from 'remark-gfm';
// import tailwindcss from 'tailwindcss'; // REMOVED: PostCSS plugin is @tailwindcss/postcss
import autoprefixer from 'autoprefixer';

import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import remarkHexoTags from './src/lib/remark-hexo-tags.mjs';
import { printBrandBanner } from './scripts/brand-banner.mjs';

function epocanvasBrandIntegration() {
  let hasPrinted = false;
  return {
    name: 'epocanvas-brand-banner',
    hooks: {
      'astro:server:setup': () => {
        if (!hasPrinted) {
          hasPrinted = true;
          printBrandBanner();
        }
      },
      'astro:server:start': () => {
        if (!hasPrinted) {
          hasPrinted = true;
          printBrandBanner();
        }
      },
    },
  };
}

// The official guestbook thread is load-bearing: `/guestbook/#gesture-pinned_welcome_official` has
// to resolve on every `astro dev`, with or without the supervisor. Checking on every start and
// restart means a regression is announced in the terminal instead of discovered in the browser.
function guestbookSelfCheckIntegration() {
  return {
    name: 'guestbook-dev-self-check',
    hooks: {
      'astro:server:start': ({ address }) => {
        const bind = address && typeof address === 'object' ? address : null;
        const host = !bind?.address || bind.address === '0.0.0.0' || bind.address === '::'
          ? '127.0.0.1'
          : bind.address === '::1' ? '[::1]' : bind.address;
        const port = bind?.port;
        // Every path below leaves a line in the terminal: a silent skip would be the very blind spot this closes.
        if (!port) {
          console.warn(`[guestbook] self-check skipped: the dev server reported no port (${JSON.stringify(address)})`);
          return;
        }
        const base = `http://${host}:${port}`;
        const expectations = [
          ['guestbook page', '/guestbook/', (res, body) => res.status === 200 && String(body).includes('id="guestbook-dashboard"')],
          ['official thread', '/api/gestures?id=pinned_welcome_official&trackView=0', (res, body) => res.status === 200 && body?.ok === true && body?.gesture?.id === 'pinned_welcome_official'],
          ['board list', '/api/comments?slug=guestbook&sort=new', (res, body) => res.status === 200 && body?.ok === true && Array.isArray(body?.comments)],
        ];
        void (async () => {
          const failed = [];
          for (const [label, route, passes] of expectations) {
            try {
              const res = await fetch(base + route, { signal: AbortSignal.timeout(180000) });
              const isJson = (res.headers.get('content-type') || '').includes('application/json');
              const body = isJson ? await res.json() : await res.text();
              if (!passes(res, body)) {
                failed.push(`${label} answered ${res.status} ${isJson ? JSON.stringify(body).slice(0, 100) : 'a non-JSON page'}`);
              }
            } catch (error) {
              failed.push(`${label} is unreachable (${error.message})`);
            }
          }
          if (failed.length) {
            console.error(`[guestbook] SELF-CHECK FAILED on ${base}: ${failed.join('; ')}. Confirm with "node scripts/verify-guestbook-local.mjs", then serve through "npm run dev:stable".`);
          } else {
            console.log(`[guestbook] self-check passed on ${base}: page, official thread and board list answer.`);
          }
        })();
      },
    },
  };
}

import fs from 'fs';
import path from 'path';

function getEnvVar(key) {
  if (process.env[key]) return process.env[key];
  try {
    for (const file of ['.env', '.dev.vars']) {
      const envPath = path.resolve(process.cwd(), file);
      if (fs.existsSync(envPath)) {
        const content = fs.readFileSync(envPath, 'utf8');
        for (const line of content.split('\n')) {
          const trimmed = line.trim();
          if (trimmed && !trimmed.startsWith('#')) {
            const eqIdx = trimmed.indexOf('=');
            if (eqIdx !== -1) {
              const k = trimmed.slice(0, eqIdx).trim();
              const v = trimmed.slice(eqIdx + 1).trim().replace(/^["'](.*)["']$/, '$1');
              if (k === key) return v;
            }
          }
        }
      }
    }
  } catch (_) {}
  return '';
}

function chronralAiDevIntegration() {
  return {
    name: 'chronral-ai-dev-middleware',
    hooks: {
      'astro:server:setup': ({ server }) => {
        server.middlewares.use(async (req, res, next) => {
          if (req.url && (req.url === '/api/ai-summary' || req.url.startsWith('/api/ai-summary?')) && req.method === 'POST') {
            try {
              const chunks = [];
              for await (const chunk of req) {
                chunks.push(chunk);
              }
              const bodyStr = Buffer.concat(chunks).toString('utf8');
              const payload = JSON.parse(bodyStr || '{}');
              const { processAiSummaryRequest } = await import('./src/lib/server-ai-summary.ts');
              const result = await processAiSummaryRequest(payload, {
                instanceAiBaseUrl: getEnvVar('INSTANCE_AI_BASE_URL') || process.env.INSTANCE_AI_BASE_URL,
                instanceAiApiKey: getEnvVar('INSTANCE_AI_API_KEY') || process.env.INSTANCE_AI_API_KEY,
                instanceAiModel: getEnvVar('INSTANCE_AI_MODEL') || process.env.INSTANCE_AI_MODEL,
                groqApiKey: getEnvVar('GROQ_API_KEY') || process.env.GROQ_API_KEY,
                groqModel: getEnvVar('GROQ_MODEL') || process.env.GROQ_MODEL,
                aiSummaryLevel: getEnvVar('AI_SUMMARY_LEVEL') || process.env.AI_SUMMARY_LEVEL,
                aiSummaryFixedModel: getEnvVar('AI_SUMMARY_FIXED_MODEL') || process.env.AI_SUMMARY_FIXED_MODEL,
                aiSummaryModelPool: getEnvVar('AI_SUMMARY_MODEL_POOL') || process.env.AI_SUMMARY_MODEL_POOL,
                aiSummaryCustomSystemPrompt: getEnvVar('AI_SUMMARY_CUSTOM_SYSTEM_PROMPT') || process.env.AI_SUMMARY_CUSTOM_SYSTEM_PROMPT,
                aiSummaryCustomUserPrompt: getEnvVar('AI_SUMMARY_CUSTOM_USER_PROMPT') || process.env.AI_SUMMARY_CUSTOM_USER_PROMPT,
              });
              res.setHeader('Content-Type', 'application/json');
              res.writeHead(200);
              res.end(JSON.stringify(result));
              return;
            } catch (err) {
              res.setHeader('Content-Type', 'application/json');
              res.writeHead(500);
              res.end(JSON.stringify({ ok: false, error: err?.message || 'Server error' }));
              return;
            }
          }
          next();
        });
      },
    },
  };
}

function stripeAndGeoDevIntegration() {
  return {
    name: 'stripe-geo-dev-middleware',
    hooks: {
      'astro:server:setup': ({ server }) => {
        server.middlewares.use(async (req, res, next) => {
          if (req.url && (req.url === '/api/geo-profile' || req.url.startsWith('/api/geo-profile?'))) {
            const url = new URL(req.url, 'http://localhost');
            const countryQuery = url.searchParams.get('country');
            const cfCountry = req.headers['cf-ipcountry'];
            const country = (countryQuery || cfCountry || 'GLOBAL').toString().toUpperCase();
            const isMainland = country === 'CN';
            res.setHeader('Content-Type', 'application/json');
            res.writeHead(200);
            res.end(JSON.stringify({ country, isMainland }));
            return;
          }
          if (req.url && (req.url === '/api/create-payment-intent' || req.url.startsWith('/api/create-payment-intent?')) && req.method === 'POST') {
            try {
              let bodyStr = '';
              req.on('data', (chunk) => {
                bodyStr += chunk;
              });
              req.on('end', async () => {
                try {
                  const payload = JSON.parse(bodyStr || '{}');
                  const rawAmount = typeof payload?.amount === 'number' ? payload.amount : 5;
                  const currency = (payload?.currency || 'usd').toLowerCase();
                  const name = payload?.name?.trim() || '';
                  const message = payload?.message?.trim() || '';
                  const clientCountry = payload?.country || 'GLOBAL';
                  let amountInCents = Math.round(rawAmount >= 50 && Number.isInteger(rawAmount) ? rawAmount : rawAmount * 100);
                  if (amountInCents < 50) amountInCents = 50;
                  if (amountInCents > 100000) amountInCents = 100000;

                  const stripeSecretKey = getEnvVar('STRIPE_SECRET_KEY');
                  if (!stripeSecretKey) {
                    res.setHeader('Content-Type', 'application/json');
                    res.writeHead(500);
                    res.end(JSON.stringify({ ok: false, error: 'STRIPE_SECRET_KEY is not configured in environment.' }));
                    return;
                  }
                  const params = new URLSearchParams();
                  params.set('amount', String(amountInCents));
                  params.set('currency', currency);
                  params.set('automatic_payment_methods[enabled]', 'true');
                  params.set('description', `Support EpoCanvas / shijianus blog (${name || 'Anonymous'})`);
                  if (name) params.set('metadata[sponsor_name]', name);
                  if (message) params.set('metadata[sponsor_message]', message);
                  params.set('metadata[country]', clientCountry);

                  const stripeRes = await fetch('https://api.stripe.com/v1/payment_intents', {
                    method: 'POST',
                    headers: {
                      Authorization: `Bearer ${stripeSecretKey}`,
                      'Content-Type': 'application/x-www-form-urlencoded',
                    },
                    body: params.toString(),
                  });
                  const data = await stripeRes.json();
                  if (!stripeRes.ok || data.error) {
                    res.setHeader('Content-Type', 'application/json');
                    res.writeHead(400);
                    res.end(JSON.stringify({ ok: false, error: data.error?.message || 'Stripe error' }));
                    return;
                  }

                  // PaymentIntent created — TG notification is strictly deferred until payment is completed and modal closes
                  res.setHeader('Content-Type', 'application/json');
                  res.writeHead(200);
                  res.end(
                    JSON.stringify({
                      ok: true,
                      clientSecret: data.client_secret,
                      id: data.id,
                      amount: amountInCents,
                      currency,
                    }),
                  );
                } catch (err) {
                  res.setHeader('Content-Type', 'application/json');
                  res.writeHead(500);
                  res.end(JSON.stringify({ ok: false, error: err?.message || 'Server error' }));
                }
              });
            } catch (err) {
              next();
            }
            return;
          }
          if (req.url && (req.url === '/api/create-checkout-session' || req.url.startsWith('/api/create-checkout-session?')) && req.method === 'POST') {
            try {
              let bodyStr = '';
              req.on('data', (chunk) => {
                bodyStr += chunk;
              });
              req.on('end', async () => {
                try {
                  const payload = JSON.parse(bodyStr || '{}');
                  const amount = typeof payload?.amount === 'number' ? payload.amount : 5;
                  const currency = (payload?.currency || 'usd').toLowerCase();
                  const name = payload?.name?.trim() || '';
                  const message = payload?.message?.trim() || '';
                  const clientCountry = payload?.country || 'GLOBAL';
                  const returnUrl = payload?.returnUrl || 'http://localhost:4321/?stripe_return=1&session_id={CHECKOUT_SESSION_ID}';

                  const ZERO_DECIMAL = new Set(['bif','clp','gnf','jpy','kmf','krw','mga','pyg','rwf','ugx','vnd','xaf','xof','xpf']);
                  let unitAmount = amount;
                  if (!ZERO_DECIMAL.has(currency)) {
                    unitAmount = Math.round(amount * 100);
                    if (unitAmount < 50) unitAmount = 50;
                  }

                  // Determine language & product localization for Stripe Checkout App-Overview
                  const rawLocale = (payload?.locale || '').toLowerCase();
                  let stripeLocale = 'auto';
                  let productName = '赞赏支持 shijianus 博客';
                  let productDesc = '感谢您的慷慨赞赏与支持！';

                  if (rawLocale === 'zh-hant' || rawLocale === 'zh-tw' || rawLocale === 'zh-hk') {
                    stripeLocale = 'zh-HK';
                    productName = '讚賞支持 shijianus 博客';
                    productDesc = '感謝您的慷慨讚賞與支持！';
                  } else if (rawLocale === 'en') {
                    stripeLocale = 'en';
                    productName = 'Support shijianus Blog';
                    productDesc = 'Thank you for your generous support!';
                  } else if (rawLocale.startsWith('zh')) {
                    stripeLocale = 'zh';
                    productName = '赞赏支持 shijianus 博客';
                    productDesc = '感谢您的慷慨赞赏与支持！';
                  } else {
                    if (clientCountry === 'CN') {
                      stripeLocale = 'zh';
                      productName = '赞赏支持 shijianus 博客';
                      productDesc = '感谢您的慷慨赞赏与支持！';
                    } else if (clientCountry === 'HK' || clientCountry === 'TW' || clientCountry === 'MO') {
                      stripeLocale = 'zh-HK';
                      productName = '讚賞支持 shijianus 博客';
                      productDesc = '感謝您的慷慨讚賞與支持！';
                    } else if (clientCountry === 'US' || clientCountry === 'GB' || clientCountry === 'CA' || clientCountry === 'AU') {
                      stripeLocale = 'en';
                      productName = 'Support shijianus Blog';
                      productDesc = 'Thank you for your generous support!';
                    } else {
                      stripeLocale = 'auto';
                      productName = '赞赏支持 shijianus 博客';
                      productDesc = '感谢您的慷慨赞赏与支持！';
                    }
                  }

                  const stripeSecretKey = getEnvVar('STRIPE_SECRET_KEY');
                  if (!stripeSecretKey) {
                    res.setHeader('Content-Type', 'application/json');
                    res.writeHead(500);
                    res.end(JSON.stringify({ ok: false, error: 'STRIPE_SECRET_KEY is not configured in environment.' }));
                    return;
                  }

                  const params = new URLSearchParams();
                  params.set('ui_mode', 'embedded');
                  params.set('mode', 'payment');
                  params.set('return_url', returnUrl);
                  params.set('redirect_on_completion', 'if_required');
                  if (stripeLocale && stripeLocale !== 'auto') {
                    params.set('locale', stripeLocale);
                  }
                  params.set('line_items[0][price_data][currency]', currency);
                  params.set('line_items[0][price_data][unit_amount]', String(unitAmount));
                  params.set('line_items[0][price_data][product_data][name]', productName);
                  params.set('line_items[0][price_data][product_data][description]', productDesc);
                  params.set('line_items[0][quantity]', '1');
                  params.set('customer_creation', 'always');
                  if (name) params.set('metadata[sponsor_name]', name);
                  if (message) params.set('metadata[sponsor_message]', message);
                  params.set('metadata[country]', clientCountry);
                  params.set('metadata[source]', 'blog_reward_embedded_checkout');
                  params.set('metadata[payment_method]', 'Stripe Checkout Session (Cards / Apple Pay / Google Pay)');

                  const stripeRes = await fetch('https://api.stripe.com/v1/checkout/sessions', {
                    method: 'POST',
                    headers: {
                      Authorization: `Bearer ${stripeSecretKey}`,
                      'Content-Type': 'application/x-www-form-urlencoded',
                      'Stripe-Version': '2025-06-30.basil',
                    },
                    body: params.toString(),
                  });
                  const data = await stripeRes.json();
                  if (!stripeRes.ok || data.error) {
                    res.setHeader('Content-Type', 'application/json');
                    res.writeHead(400);
                    res.end(JSON.stringify({ ok: false, error: data.error?.message || 'Stripe error' }));
                    return;
                  }

                  res.setHeader('Content-Type', 'application/json');
                  res.writeHead(200);
                  res.end(
                    JSON.stringify({
                      ok: true,
                      clientSecret: data.client_secret,
                      sessionId: data.id,
                      amount,
                      currency,
                    }),
                  );
                } catch (err) {
                  res.setHeader('Content-Type', 'application/json');
                  res.writeHead(500);
                  res.end(JSON.stringify({ ok: false, error: err?.message || 'Server error' }));
                }
              });
            } catch (err) {
              next();
            }
            return;
          }
          if (req.url && (req.url === '/api/record-blessing' || req.url.startsWith('/api/record-blessing?')) && req.method === 'POST') {
            try {
              let bodyStr = '';
              req.on('data', (chunk) => {
                bodyStr += chunk;
              });
              req.on('end', async () => {
                try {
                  const payload = JSON.parse(bodyStr || '{}');
                  const amount = typeof payload?.amount === 'number' ? payload.amount : 500;
                  const currency = (payload?.currency || 'usd').toLowerCase();
                  const name = payload?.name?.trim() || '匿名支持者';
                  const message = payload?.message?.trim() || '（支持作者，感谢创作！）';
                  const clientCountry = payload?.country || 'GLOBAL';

                  const tgToken = getEnvVar('TELEGRAM_BOT_TOKEN');
                  const tgChatId = getEnvVar('TELEGRAM_CHAT_ID');
                  if (tgToken && tgChatId) {
                    const ZERO_DECIMAL_CURRENCIES = new Set(['bif','clp','djf','gnf','jpy','kmf','krw','mga','pyg','rwf','ugx','vnd','xaf','xof','xpf']);
                    const formattedAmount = ZERO_DECIMAL_CURRENCIES.has(currency)
                      ? `${amount} ${currency.toUpperCase()}`
                      : `$${(amount / 100).toFixed(2)} ${currency.toUpperCase()}`;
                    const pstFormatter = new Intl.DateTimeFormat('zh-CN', {
                      timeZone: 'America/Los_Angeles',
                      year: 'numeric',
                      month: '2-digit',
                      day: '2-digit',
                      hour: '2-digit',
                      minute: '2-digit',
                      second: '2-digit',
                      hour12: false,
                    });
                    const pstTime = `${pstFormatter.format(new Date()).replace(/\//g, '-')} PST`;
                    const triggerText = payload?.trigger === 'form_submitted'
                      ? '用户提交寄语并完成 (form_submitted)'
                      : payload?.trigger === 'page_unload'
                      ? '页面卸载/刷新拦截触发 (page_unload)'
                      : payload?.trigger === 'idle_timeout_30m'
                      ? '30分钟兜底超时自动发送 (idle_timeout_30m)'
                      : '模态框手动关闭触发 (modal_closed)';

                    const sanitize = (s) => (s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
                    const text = [
                      `🎉 <b>收到赞赏者的寄语祝福</b>`,
                      `━━━━━━━━━━━━━━━━━━`,
                      `💰 <b>赞赏金额</b>: <code>${formattedAmount}</code> <i>(支付已完成 ✓)</i>`,
                      `👤 <b>赞赏者</b>: <b>${sanitize(name)}</b>`,
                      `💬 <b>寄语祝福</b>: ${sanitize(message)}`,
                      `🌍 <b>地区 / IP</b>: <code>${sanitize(clientCountry)}</code> (Dev Server)`,
                      `💳 <b>支付通道</b>: ${sanitize(payload?.paymentMethod || 'Stripe Checkout (Cards / Apple Pay / Google Pay / Link)')}`,
                      `🆔 <b>订单标识</b>: <code>${sanitize(payload?.id || 'N/A')}</code>`,
                      `🕒 <b>完成时间</b>: <code>${pstTime}</code>`,
                      `⚡️ <b>触发机制</b>: <code>${triggerText}</code>`,
                      `━━━━━━━━━━━━━━━━━━`,
                    ].join('\n');
                    fetch(`https://api.telegram.org/bot${tgToken}/sendMessage`, {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ chat_id: tgChatId, text, parse_mode: 'HTML' }),
                    }).catch(() => {});
                  }

                  res.setHeader('Content-Type', 'application/json');
                  res.writeHead(200);
                  res.end(JSON.stringify({ ok: true, message: 'Blessing recorded successfully' }));
                } catch (err) {
                  res.setHeader('Content-Type', 'application/json');
                  res.writeHead(500);
                  res.end(JSON.stringify({ ok: false, error: err?.message || 'Server error' }));
                }
              });
            } catch (err) {
              next();
            }
            return;
          }
          next();
        });
      },
    },
  };
}

function commentsDevIntegration() {
  return {
    name: 'comments-dev-middleware',
    hooks: {
      'astro:server:setup': async ({ server }) => {
        const { openGuestbookStore } = await import('./scripts/guestbook-dev-store.mjs');
        const store = openGuestbookStore(server.config.root);
        server.middlewares.use(async (req, res, next) => {
          const rawUrl = req.url || '';
          const isCommentsApi = rawUrl === '/api/comments' || rawUrl.startsWith('/api/comments?') || rawUrl.startsWith('/api/comments/');
          const isGesturesApi = rawUrl === '/api/gestures' || rawUrl.startsWith('/api/gestures?') || rawUrl.startsWith('/api/gestures/');
          if (isCommentsApi || isGesturesApi) {
            try {
              const protocol = req.socket?.encrypted ? 'https' : 'http';
              const host = req.headers.host || 'localhost:4321';
              const fullUrl = new URL(rawUrl, `${protocol}://${host}`);

              const chunks = [];
              for await (const chunk of req) {
                chunks.push(chunk);
              }
              const bodyBuffer = Buffer.concat(chunks);
              const hasBody = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method || '') && bodyBuffer.length > 0;

              const webHeaders = new Headers();
              for (const [key, value] of Object.entries(req.headers)) {
                if (Array.isArray(value)) {
                  for (const v of value) webHeaders.append(key, v);
                } else if (value !== undefined) {
                  webHeaders.set(key, value);
                }
              }

              const webReq = new Request(fullUrl.toString(), {
                method: req.method,
                headers: webHeaders,
                body: hasBody ? bodyBuffer : undefined,
              });

              const { onRequest } = isGesturesApi
                ? await import('./functions/api/gestures.ts')
                : await import('./functions/api/comments.ts');
              store.refill();
              const webRes = await onRequest({
                request: webReq,
                env: {
                  ...process.env,
                  DB: undefined,
                  IS_DEV: 'true',
                  saveDevStore: store.saveDevStore,
                  TELEGRAM_BOT_TOKEN: getEnvVar('TELEGRAM_BOT_TOKEN'),
                  TELEGRAM_CHAT_ID: getEnvVar('TELEGRAM_CHAT_ID'),
                  ADMIN_TOKEN: getEnvVar('ADMIN_TOKEN'),
                },
              });

              res.statusCode = webRes.status;
              webRes.headers.forEach((val, key) => {
                res.setHeader(key, val);
              });
              const resBody = await webRes.text();
              res.end(resBody);
              return;
            } catch (err) {
              console.error('[Dev Comments Middleware Error]:', err);
              res.setHeader('Content-Type', 'application/json; charset=utf-8');
              res.statusCode = 500;
              res.end(JSON.stringify({ ok: false, error: err?.message || 'Dev comments middleware error' }));
              return;
            }
          }
          next();
        });
      },
    },
  };
}

function authDevIntegration() {
  return {
    name: 'auth-dev-middleware',
    hooks: {
      'astro:server:setup': ({ server }) => {
        server.middlewares.use(async (req, res, next) => {
          const rawUrl = req.url || '';
          if (rawUrl === '/api/auth' || rawUrl.startsWith('/api/auth?') || rawUrl.startsWith('/api/auth/')) {
            try {
              const protocol = req.socket?.encrypted ? 'https' : 'http';
              const host = req.headers.host || 'localhost:4321';
              const fullUrl = new URL(rawUrl, `${protocol}://${host}`);

              const chunks = [];
              for await (const chunk of req) {
                chunks.push(chunk);
              }
              const bodyBuffer = Buffer.concat(chunks);
              const hasBody = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method || '') && bodyBuffer.length > 0;

              const webHeaders = new Headers();
              for (const [key, value] of Object.entries(req.headers)) {
                if (Array.isArray(value)) {
                  for (const v of value) webHeaders.append(key, v);
                } else if (value !== undefined) {
                  webHeaders.set(key, value);
                }
              }

              const webReq = new Request(fullUrl.toString(), {
                method: req.method,
                headers: webHeaders,
                body: hasBody ? bodyBuffer : undefined,
              });

              const { onRequest } = await import('./functions/api/auth.ts');
              const webRes = await onRequest({
                request: webReq,
                env: {
                  ...process.env,
                  IS_DEV: 'true',
                  EPOMAIL_BASE_URL: getEnvVar('EPOMAIL_BASE_URL'),
                  EPOMAIL_CLIENT_ID: getEnvVar('EPOMAIL_CLIENT_ID'),
                  EPOMAIL_CLIENT_SECRET: getEnvVar('EPOMAIL_CLIENT_SECRET'),
                  EPOMAIL_REDIRECT_URI: getEnvVar('EPOMAIL_REDIRECT_URI'),
                  ADMIN_TOKEN: getEnvVar('ADMIN_TOKEN'),
                  ADMIN_EMAIL: getEnvVar('ADMIN_EMAIL'),
                  EPOMAIL_AUTHORITATIVE_HOST: getEnvVar('EPOMAIL_AUTHORITATIVE_HOST'),
                },
              });

              res.statusCode = webRes.status;
              webRes.headers.forEach((val, key) => {
                res.setHeader(key, val);
              });
              const resBody = await webRes.text();
              res.end(resBody);
              return;
            } catch (err) {
              console.error('[Dev Auth Middleware Error]:', err);
              res.setHeader('Content-Type', 'application/json; charset=utf-8');
              res.statusCode = 500;
              res.end(JSON.stringify({ ok: false, error: err?.message || 'Dev auth middleware error' }));
              return;
            }
          }
          next();
        });
      },
    },
  };
}

function formsAndFriendsDevIntegration() {
  return {
    name: 'forms-friends-dev-middleware',
    hooks: {
      'astro:server:setup': ({ server }) => {
        server.middlewares.use(async (req, res, next) => {
          const rawUrl = req.url || '';
          if (
            rawUrl === '/api/friends/apply' ||
            rawUrl.startsWith('/api/friends/apply?') ||
            rawUrl === '/api/forms/submit' ||
            rawUrl.startsWith('/api/forms/submit?')
          ) {
            try {
              const protocol = req.socket?.encrypted ? 'https' : 'http';
              const host = req.headers.host || 'localhost:4321';
              const fullUrl = new URL(rawUrl, `${protocol}://${host}`);

              const chunks = [];
              for await (const chunk of req) {
                chunks.push(chunk);
              }
              const bodyBuffer = Buffer.concat(chunks);
              const hasBody = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method || '') && bodyBuffer.length > 0;

              const webHeaders = new Headers();
              for (const [key, value] of Object.entries(req.headers)) {
                if (Array.isArray(value)) {
                  for (const v of value) webHeaders.append(key, v);
                } else if (value !== undefined) {
                  webHeaders.set(key, value);
                }
              }

              const webReq = new Request(fullUrl.toString(), {
                method: req.method,
                headers: webHeaders,
                body: hasBody ? bodyBuffer : undefined,
              });

              const isFriendsApply = rawUrl.includes('/friends/apply');
              const handlerModule = isFriendsApply
                ? await import('./functions/api/friends/apply.ts')
                : await import('./functions/api/forms/submit.ts');

              const webRes = await handlerModule.onRequest({
                request: webReq,
                env: {
                  ...process.env,
                  IS_DEV: 'true',
                  TELEGRAM_BOT_TOKEN: getEnvVar('TELEGRAM_BOT_TOKEN'),
                  TELEGRAM_CHAT_ID: getEnvVar('TELEGRAM_CHAT_ID'),
                },
              });

              res.statusCode = webRes.status;
              webRes.headers.forEach((val, key) => {
                res.setHeader(key, val);
              });
              const resBody = await webRes.text();
              res.end(resBody);
              return;
            } catch (err) {
              console.error('[Dev Forms Middleware Error]:', err);
              res.setHeader('Content-Type', 'application/json; charset=utf-8');
              res.statusCode = 500;
              res.end(JSON.stringify({ ok: false, error: err?.message || 'Dev forms middleware error' }));
              return;
            }
          }
          next();
        });
      },
    },
  };
}

function imageUploadDevIntegration() {
  return {
    name: 'image-upload-dev-middleware',
    hooks: {
      'astro:server:setup': ({ server }) => {
        server.middlewares.use(async (req, res, next) => {
          const rawUrl = req.url || '';
          if (rawUrl === '/api/upload-image' || rawUrl.startsWith('/api/upload-image?')) {
            try {
              const protocol = req.socket?.encrypted ? 'https' : 'http';
              const host = req.headers.host || 'localhost:4321';
              const fullUrl = new URL(rawUrl, `${protocol}://${host}`);

              const chunks = [];
              for await (const chunk of req) {
                chunks.push(chunk);
              }
              const bodyBuffer = Buffer.concat(chunks);
              const hasBody = ['POST', 'PUT', 'PATCH'].includes(req.method || '') && bodyBuffer.length > 0;

              const webHeaders = new Headers();
              for (const [key, value] of Object.entries(req.headers)) {
                if (Array.isArray(value)) {
                  for (const v of value) webHeaders.append(key, v);
                } else if (value !== undefined) {
                  webHeaders.set(key, value);
                }
              }

              const webReq = new Request(fullUrl.toString(), {
                method: req.method,
                headers: webHeaders,
                body: hasBody ? bodyBuffer : undefined,
              });

              const { onRequest } = await import('./functions/api/upload-image.ts');
              const webRes = await onRequest({
                request: webReq,
                env: {
                  ...process.env,
                  IMAGE_HOST_URL: getEnvVar('IMAGE_HOST_URL') || 'https://img.epocanvas.com',
                  IMAGE_HOST_TOKEN: getEnvVar('IMAGE_HOST_TOKEN') || '',
                },
              });

              res.statusCode = webRes.status;
              webRes.headers.forEach((val, key) => {
                res.setHeader(key, val);
              });
              const resBody = await webRes.text();
              res.end(resBody);
              return;
            } catch (err) {
              console.error('[Dev Image Upload Middleware Error]:', err);
              res.setHeader('Content-Type', 'application/json; charset=utf-8');
              res.statusCode = 500;
              res.end(JSON.stringify({ ok: false, error: err?.message || 'Dev image upload middleware error' }));
              return;
            }
          }
          next();
        });
      },
    },
  };
}

function secureProtectedPostsIntegration() {
  return {
    name: 'secure-protected-posts',
    hooks: {
      'astro:build:done': async ({ dir }) => {
        const outDir = dir instanceof URL ? fileURLToPath(dir) : String(dir);
        const postsDir = path.resolve(outDir, 'posts');
        if (!fs.existsSync(postsDir)) return;

        const crypto = await import('node:crypto');

        function processHtmlFile(filePath) {
          let html = fs.readFileSync(filePath, 'utf8');
          const templateRegex = /<template\s+id="shijianus-protected-variants-template"\s+data-expected-hash="([a-f0-9]{64})"\s+data-post-id="([^"]+)">([\s\S]*?)<\/template>/gi;

          let match;
          let modified = false;
          while ((match = templateRegex.exec(html)) !== null) {
            const fullMatch = match[0];
            const hash = match[1];
            const postId = match[2];
            const rawContent = match[3];

            // Cryptographically encrypt rawContent using AES-256-GCM
            const salt = crypto.randomBytes(16);
            const iv = crypto.randomBytes(12);
            const derivedKey = crypto.createHash('sha256').update(Buffer.concat([salt, Buffer.from(hash, 'utf8')])).digest();
            const cipher = crypto.createCipheriv('aes-256-gcm', derivedKey, iv);
            const encrypted = Buffer.concat([cipher.update(rawContent, 'utf8'), cipher.final()]);
            const tag = cipher.getAuthTag();

            const encryptedPayloadTag = `<div id="shijianus-protected-encrypted-payload" data-post-id="${postId}" data-salt="${salt.toString('hex')}" data-iv="${iv.toString('hex')}" data-tag="${tag.toString('hex')}" data-ciphertext="${encrypted.toString('base64')}"></div>`;

            html = html.replace(fullMatch, encryptedPayloadTag);
            modified = true;
          }

          if (modified) {
            fs.writeFileSync(filePath, html, 'utf8');
            console.log(`[SecureProtectedPosts] Encrypted protected variants in: ${path.relative(process.cwd(), filePath)}`);
          }
        }

        function walk(currentDir) {
          for (const entry of fs.readdirSync(currentDir, { withFileTypes: true })) {
            const fullPath = path.join(currentDir, entry.name);
            if (entry.isDirectory()) {
              walk(fullPath);
            } else if (entry.isFile() && entry.name.endsWith('.html')) {
              processHtmlFile(fullPath);
            }
          }
        }

        walk(postsDir);
      },
    },
  };
}

const mindmapLang = {
  name: 'mindmap',
  scopeName: 'source.mindmap',
  displayName: 'Mindmap',
  patterns: [{ include: 'source.gfm' }],
};

const formLang = {
  name: 'form',
  scopeName: 'source.form',
  displayName: 'Form',
  patterns: [{ include: 'source.yaml' }],
};

const sheetLang = {
  name: 'sheet',
  scopeName: 'source.sheet',
  displayName: 'Sheet',
  patterns: [{ include: 'source.yaml' }],
};

const collectionTableLang = {
  name: 'collection-table',
  scopeName: 'source.collection-table',
  displayName: 'CollectionTable',
  patterns: [{ include: 'source.yaml' }],
};

const msformLang = {
  name: 'msform',
  aliases: ['microsoft-forms'],
  scopeName: 'source.msform',
  displayName: 'MicrosoftForms',
  patterns: [{ include: 'source.yaml' }],
};

const markmapLang = {
  name: 'markmap',
  scopeName: 'source.markmap',
  displayName: 'Markmap',
  patterns: [{ include: 'source.gfm' }],
};

// https://astro.build/config
const buildTarget = process.env.BLOG_BUILD_TARGET === 'static' ? 'static' : 'server';
const isStaticBuild = buildTarget === 'static';
const site = process.env.SITE_URL || 'https://shijian.us';
const base = process.env.SITE_BASE || '/';

export default defineConfig({
  site,
  base,
  output: isStaticBuild ? 'static' : 'server',
  build: {
    concurrency: 1,
  },
  ...(isStaticBuild
    ? {}
    : {
        adapter: node({
          mode: 'standalone',
        }),
      }),
  devToolbar: {
    enabled: false,
  },
  integrations: [
    epocanvasBrandIntegration(),
    guestbookSelfCheckIntegration(),
    chronralAiDevIntegration(),
    stripeAndGeoDevIntegration(),
    commentsDevIntegration(),
    formsAndFriendsDevIntegration(),
    authDevIntegration(),
    imageUploadDevIntegration(),
    secureProtectedPostsIntegration(),
    // The ambient engine also runs from a plain Astro script, before island
    // hydration installs React's development preamble. It needs no Fast Refresh.
    react({ exclude: ['**/src/components/ThemeUniverse.tsx'] }),
    mdx(),
  ],
  markdown: {
    remarkPlugins: [remarkHexoTags, remarkGfm, remarkMath],
    rehypePlugins: [rehypeKatex],
    shikiConfig: {
      themes: {
        light: 'github-light',
        dark: 'github-dark-dimmed',
      },
      langs: [mindmapLang, markmapLang, formLang, sheetLang, collectionTableLang, msformLang],
      transformers: [
        {
          pre(node) {
            const lang = this.options?.lang;
            if (lang === 'mindmap' || lang === 'markmap') {
              node.properties['data-language'] = lang;
              node.properties['class'] = ((node.properties['class'] || '') + ` language-${lang} mindmap-block`).trim();
            } else if (lang === 'form' || lang === 'yaml:form' || lang === 'sheet' || lang === 'collection-table' || lang === 'collection-sheet' || lang === 'msform' || lang === 'microsoft-forms') {
              node.properties['data-language'] = lang;
              node.properties['class'] = ((node.properties['class'] || '') + ` language-${lang} form-block sheet-block`).trim();
            }
          },
        },
      ],
      wrap: false,
    },
  },
  vite: {
    plugins: [tailwindcssVite()], // Use the vite plugin here
    css: {
      postcss: {
        plugins: [
          autoprefixer(),
        ],
      },
    },
    ssr: {
      noExternal: ['lucide-react'],
    },
    optimizeDeps: {
      include: ['lucide-react'],
    },
    server: {
      cors: true,
      watch: {
        ignored: ['**/.comments-dev.json*', '**/.boosts-dev.json*'],
      },
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': '*',
      },
    },
  },
});

