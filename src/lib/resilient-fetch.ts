// Reads only. Retrying a publish or an edit could duplicate the operation.
export class ReadError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

function wait(ms: number, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', cancel);
      resolve();
    }, ms);
    function cancel() {
      clearTimeout(timer);
      reject(signal?.reason);
    }
    if (signal?.aborted) cancel();
    else signal?.addEventListener('abort', cancel, { once: true });
  });
}

export interface ReadOptions {
  signal?: AbortSignal;
  headers?: HeadersInit;
  budgetMs?: number;
  timeoutMs?: number;
  onRetry?: () => void;
}

// One clock covers the connection, response body and backoff. A route change cancels all three.
export async function readJsonWithRetry<T>(
  url: (attempt: number) => string,
  decode: (payload: unknown) => T | null,
  { headers, signal, budgetMs = 15000, timeoutMs = 8000, onRetry }: ReadOptions = {},
): Promise<T> {
  const deadline = Date.now() + budgetMs;
  const delays = [400, 1000, 2000];
  for (let attempt = 0; ; attempt++) {
    if (signal?.aborted) throw signal.reason;
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw new Error('读取超时');
    const controller = new AbortController();
    const abort = () => controller.abort();
    signal?.addEventListener('abort', abort, { once: true });
    const timer = setTimeout(abort, Math.min(timeoutMs, remaining));
    let delay = delays[attempt];
    try {
      const res = await fetch(url(attempt), { headers, signal: controller.signal, cache: 'no-store' });
      if (res.status === 429 || res.status >= 500) {
        const retryAfter = Number(res.headers.get('retry-after')) * 1000;
        if (retryAfter > 0) delay = Math.max(delay, retryAfter);
        void res.body?.cancel().catch(() => {});
        throw new Error(`HTTP ${res.status}`);
      }
      const json = /\bapplication\/json\b/i.test(res.headers.get('content-type') || '');
      if (!res.ok) {
        const body = json ? await res.json().catch(() => null) : null;
        const error = typeof body?.error === 'string' ? body.error : `HTTP ${res.status}`;
        throw new ReadError(error, res.status);
      }
      if (!json) {
        void res.body?.cancel().catch(() => {});
        throw new Error('接口未返回 JSON');
      }
      const body = await res.json();
      if (body?.ok === false) {
        throw new ReadError(typeof body.error === 'string' ? body.error : '读取失败', res.status);
      }
      const result = decode(body);
      if (result === null) throw new Error('接口返回的数据不完整');
      if (signal?.aborted) throw signal.reason;
      return result;
    } catch (error) {
      if (signal?.aborted) throw signal.reason;
      if (error instanceof ReadError || attempt >= delays.length || Date.now() + delay >= deadline) throw error;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
    }
    onRetry?.();
    await wait(delay, signal);
  }
}
