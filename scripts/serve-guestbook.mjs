// Usage: node scripts/serve-guestbook.mjs <static build directory> [port]
import { seedWelcome, withGuestbookServer } from './guestbook-test-server.mjs';

const [directory, port] = process.argv.slice(2);
await withGuestbookServer(async ({ base }) => {
  console.log(`Local guestbook (temporary D1): ${base}/guestbook/#gesture-pinned_welcome_official`);
  await new Promise((done) => {
    process.once('SIGINT', done);
    process.once('SIGTERM', done);
  });
}, { directory, port, setup: seedWelcome });
