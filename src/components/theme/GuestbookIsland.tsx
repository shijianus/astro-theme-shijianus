import GuestbookBoard from './GuestbookBoard';
import { GuestbookErrorBoundary } from './guestbook/GuestbookErrorBoundary';

// Island root: the boundary sits outside the board so that a crash anywhere inside it is caught.
export default function GuestbookIsland() {
  return (
    <GuestbookErrorBoundary
      message="留言板加载失败，请重试"
      buttonLabel="重新加载"
      onReset={() => window.location.reload()}
    >
      <GuestbookBoard />
    </GuestbookErrorBoundary>
  );
}
