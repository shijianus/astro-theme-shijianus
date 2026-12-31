import { useEffect, useRef } from 'react';

// A dev restart can outlast a single read. Back off while the page is visible; let a real
// reconnect or tab activation wake it sooner. Definitive refusals never enter this loop.
export function useGuestbookRecovery(failed: boolean, retry: () => void) {
  const callback = useRef(retry);
  callback.current = retry;
  useEffect(() => {
    if (!failed) return;
    const wake = () => {
      if (!document.hidden && navigator.onLine !== false) callback.current();
    };
    const timers = [10000, 30000, 60000, 105000, 165000].map(ms => window.setTimeout(wake, ms));
    window.addEventListener('online', wake);
    document.addEventListener('visibilitychange', wake);
    return () => {
      timers.forEach(timer => window.clearTimeout(timer));
      window.removeEventListener('online', wake);
      document.removeEventListener('visibilitychange', wake);
    };
  }, [failed]);
}
