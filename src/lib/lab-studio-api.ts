const path = '/api/lab-works';
const loopback = new Set(['127.0.0.1', 'localhost', '[::1]']);

export function isLabTestService(): boolean {
  return typeof window !== 'undefined' && loopback.has(window.location.hostname);
}

// A static local preview can pair with an explicitly selected development server.
export function studioApiUrl(query = ''): string {
  const configured = import.meta.env.PUBLIC_LAB_STUDIO_DEV_ORIGIN;
  if (configured && typeof window !== 'undefined' && window.location.protocol === 'http:' && loopback.has(window.location.hostname)) {
    try {
      const url = new URL(configured);
      if (url.protocol === 'http:' && loopback.has(url.hostname) && url.origin === configured) {
        return `${url.origin}${path}${query}`;
      }
    } catch { /* Use the same-origin service for invalid configuration. */ }
  }
  return `${path}${query}`;
}
