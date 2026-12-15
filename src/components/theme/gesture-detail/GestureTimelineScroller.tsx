import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { gestureTimestamp } from '../../../lib/gesture-text';
import {
  formatCompactRelative,
  formatMonthDay,
  type GestureNode,
} from '../../../lib/gesture-detail-client';
import {
  IconArrowUpToLine,
  IconBellFilled,
  IconCaretUpFilled,
  IconCloseBold,
  IconLayersFilled,
  IconReplyFilled,
} from './GestureIcons';

interface Props {
  content: RefObject<HTMLElement | null>;
  floors: GestureNode[];
  page: number;
  latest: string;
  origin: number | null;
  fading: boolean;
  hotOnly: boolean;
  subscribed: boolean;
  canQuickReply: boolean;
  onToggleHot: () => void;
  onQuickReply: () => void;
  onToggleSubscribe: () => void;
  onJump: (floor: number, offset?: number, instant?: boolean) => void;
  onReturn: () => void;
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

/**
 * Desktop (> 768px): Borderless vertical timeline scroller with zero-jitter drag state machine.
 * Mobile (<= 768px): Discourse-style bottom-center floating progress pill (`1 / 5`) + smooth half-screen timeline drawer.
 */
export function GestureTimelineScroller({
  content,
  floors,
  page,
  latest,
  origin,
  fading,
  hotOnly,
  subscribed,
  canQuickReply,
  onToggleHot,
  onQuickReply,
  onToggleSubscribe,
  onJump,
  onReturn,
}: Props) {
  const [currentFloor, setCurrentFloor] = useState(1);
  const [dragRatio, setDragRatio] = useState<number | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [floorInput, setFloorInput] = useState('');
  const [mobileSheetOpen, setMobileSheetOpen] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  const railRef = useRef<HTMLDivElement>(null);
  const isDraggingRef = useRef(false);
  const dragRailRectRef = useRef<{ top: number; height: number } | null>(null);
  const dragRafRef = useRef(0);
  const pendingRatioRef = useRef<number | null>(null);

  const total = Math.max(1, floors.length);
  const readingTop = () => (document.getElementById('nav')?.getBoundingClientRect().height || 60) + 20;

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => () => cancelAnimationFrame(dragRafRef.current), []);

  useEffect(() => {
    if (!mobileSheetOpen) return;
    const overflow = document.body.style.overflow;
    const previousFocus = document.activeElement as HTMLElement | null;
    document.body.style.overflow = 'hidden';
    const sheet = document.querySelector<HTMLElement>('.gd-mobile-tl-sheet');
    sheet?.querySelector<HTMLElement>('button')?.focus({ preventScroll: true });
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileSheetOpen(false);
      if (e.key === 'Tab' && sheet) {
        const controls = [...sheet.querySelectorAll<HTMLElement>('button:not(:disabled), input, [tabindex="0"]')];
        const first = controls[0], last = controls[controls.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
      }
    };
    const onResize = () => {
      if (window.innerWidth > 768) setMobileSheetOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', onResize);
    return () => {
      document.body.style.overflow = overflow;
      previousFocus?.focus({ preventScroll: true });
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onResize);
    };
  }, [mobileSheetOpen]);

  // Guarantee latest activity timestamp is never earlier than the OP start date.
  const latestActivity = useMemo(() => {
    const candidates = [
      latest,
      ...floors.flatMap((floor) => [floor.createdAt, floor.updatedAt || floor.createdAt]),
    ]
      .filter(Boolean)
      .map(gestureTimestamp)
      .filter((iso) => Number.isFinite(Date.parse(iso)));

    const startTs = floors[0]?.createdAt ? Date.parse(gestureTimestamp(floors[0].createdAt)) : 0;
    let bestIso = floors[0]?.createdAt ? gestureTimestamp(floors[0].createdAt) : '';
    let bestTs = Number.isFinite(startTs) ? startTs : 0;

    for (const iso of candidates) {
      const ts = Date.parse(iso);
      if (ts >= bestTs) {
        bestTs = ts;
        bestIso = iso;
      }
    }
    return bestIso;
  }, [latest, floors]);

  const relativeLatest = formatCompactRelative(latestActivity, now);

  // Scroll spy: strictly skips updates while user is dragging the thumb.
  useLayoutEffect(() => {
    const main = content.current;
    if (!main) return;
    const elements = Array.from(main.querySelectorAll<HTMLElement>('[data-floor-index]'));
    let frame = 0;

    function syncFromScroll() {
      frame = 0;
      if (isDraggingRef.current) return;
      if (elements.length === 0) return;

      const headerBottom = readingTop();
      const anchor = headerBottom + 48;

      let lo = 0;
      let hi = elements.length;
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (elements[mid].getBoundingClientRect().top <= anchor) lo = mid + 1;
        else hi = mid;
      }

      let idx = Math.max(0, lo - 1);
      while (idx + 1 < elements.length) {
        const curRect = elements[idx].getBoundingClientRect();
        const nextRect = elements[idx + 1].getBoundingClientRect();
        if (curRect.bottom <= headerBottom && nextRect.top < window.innerHeight * 0.85) {
          idx += 1;
        } else {
          break;
        }
      }

      // The site footer can extend far beyond the final floor.
      const lastRect = elements[elements.length - 1].getBoundingClientRect();
      if (window.scrollY > 80 && lastRect.bottom <= window.innerHeight + 8 &&
          lastRect.top <= window.innerHeight * 0.4) {
        idx = elements.length - 1;
      }

      const detected = Number(elements[idx]?.dataset.floorIndex || 1);
      setCurrentFloor(detected);
    }

    const onScrollOrResize = () => {
      if (isDraggingRef.current) return;
      if (!frame) frame = requestAnimationFrame(syncFromScroll);
    };

    const resizeObserver = new ResizeObserver(onScrollOrResize);
    resizeObserver.observe(main);
    window.addEventListener('scroll', onScrollOrResize, { passive: true });
    window.addEventListener('resize', onScrollOrResize);
    syncFromScroll();

    return () => {
      resizeObserver.disconnect();
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', onScrollOrResize);
      window.removeEventListener('resize', onScrollOrResize);
    };
  }, [page, floors, content]);

  const computeRatio = useCallback((clientY: number): number => {
    const locked = dragRailRectRef.current;
    if (locked && locked.height > 0) {
      return clamp01((clientY - locked.top) / locked.height);
    }
    const rail = railRef.current;
    if (!rail) return 0;
    const rect = rail.getBoundingClientRect();
    if (rect.height <= 0) return 0;
    return clamp01((clientY - rect.top) / rect.height);
  }, []);

  const applyInstantScrollForRatio = useCallback(
    (ratio: number) => {
      const main = content.current;
      if (!main) return false;
      const mounted = Array.from(main.querySelectorAll<HTMLElement>('[data-floor-index]'));
      if (mounted.length === 0) return false;

      const stickyOffset = readingTop();
      const maxDocScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);

      if (mounted.length === total && !hotOnly) {
        const anchors: number[] = [];
        for (let i = 0; i < mounted.length; i += 1) {
          const rawTop = window.scrollY + mounted[i].getBoundingClientRect().top - stickyOffset;
          const clamped = Math.max(0, Math.min(maxDocScroll, rawTop));
          anchors.push(i > 0 ? Math.max(anchors[i - 1], clamped) : clamped);
        }
        const pos = ratio * Math.max(0, anchors.length - 1);
        const lo = Math.floor(pos);
        const hi = Math.min(anchors.length - 1, Math.ceil(pos));
        const frac = pos - lo;
        const targetScrollY = anchors[lo] + (anchors[hi] - anchors[lo]) * frac;
        window.scrollTo({ top: targetScrollY, behavior: 'instant' });
        return true;
      }

      const targetFloor = total > 1 ? Math.round(ratio * (total - 1)) + 1 : 1;
      const el = document.getElementById(`floor-${targetFloor}`);
      if (el) {
        const rawTop = window.scrollY + el.getBoundingClientRect().top - stickyOffset;
        const targetScrollY = Math.max(0, Math.min(maxDocScroll, rawTop));
        window.scrollTo({ top: targetScrollY, behavior: 'instant' });
        return true;
      }
      return false;
    },
    [content, total, hotOnly],
  );

  const scheduleDragScroll = useCallback(
    (ratio: number) => {
      pendingRatioRef.current = ratio;
      if (dragRafRef.current) return;
      dragRafRef.current = requestAnimationFrame(() => {
        dragRafRef.current = 0;
        if (pendingRatioRef.current !== null) {
          applyInstantScrollForRatio(pendingRatioRef.current);
        }
      });
    },
    [applyInstantScrollForRatio],
  );

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    dragRailRectRef.current = rect && rect.height > 0 ? { top: rect.top, height: rect.height } : null;
    isDraggingRef.current = true;
    setIsDragging(true);
    e.currentTarget.setPointerCapture(e.pointerId);
    const ratio = computeRatio(e.clientY);
    setDragRatio(ratio);
    scheduleDragScroll(ratio);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDraggingRef.current) return;
    const ratio = computeRatio(e.clientY);
    setDragRatio(ratio);
    scheduleDragScroll(ratio);
  };

  const finishDrag = (e: React.PointerEvent<HTMLDivElement>, commit: boolean) => {
    if (!isDraggingRef.current) return;
    cancelAnimationFrame(dragRafRef.current);
    dragRafRef.current = 0;

    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }

    const finalRatio = commit ? computeRatio(e.clientY) : (pendingRatioRef.current ?? 0);
    const targetFloor = total > 1 ? Math.round(finalRatio * (total - 1)) + 1 : 1;
    pendingRatioRef.current = null;
    dragRailRectRef.current = null;
    isDraggingRef.current = false;
    setIsDragging(false);

    if (commit) {
      const scrolledInPlace = applyInstantScrollForRatio(finalRatio);
      setCurrentFloor(targetFloor);
      setDragRatio(null);
      if (!scrolledInPlace) {
        onJump(targetFloor, undefined, true);
      }
    } else {
      setDragRatio(null);
    }
  };

  const activeFloor =
    dragRatio !== null
      ? total > 1
        ? Math.round(dragRatio * (total - 1)) + 1
        : 1
      : Math.min(Math.max(1, currentFloor), total);

  const percent =
    dragRatio !== null
      ? dragRatio * 100
      : total > 1
        ? (100 * (activeFloor - 1)) / (total - 1)
        : 0;

  const pillFillPercent = total > 1 ? Math.max(12, (100 * activeFloor) / total) : 100;

  const originPercent =
    origin !== null && total > 1 ? (100 * (Math.min(origin, total) - 1)) / (total - 1) : 0;

  const activeDate = floors[activeFloor - 1]?.createdAt;
  const formatFull = (iso?: string) =>
    iso ? new Date(gestureTimestamp(iso)).toLocaleString('zh-CN') : '';

  const handleSliderKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const targets: Record<string, number> = {
      Home: 1,
      End: total,
      ArrowDown: activeFloor + 1,
      ArrowRight: activeFloor + 1,
      ArrowUp: activeFloor - 1,
      ArrowLeft: activeFloor - 1,
      PageDown: activeFloor + 40,
      PageUp: activeFloor - 40,
    };
    if (e.key in targets) {
      e.preventDefault();
      onJump(Math.min(total, Math.max(1, targets[e.key])));
    }
  };

  return (
    <>
      {/* The desktop timeline uses the measured native navigation offset. */}
      <aside className="gd-timeline-aside" aria-label="楼层时间轴">
        <button
          type="button"
          className="gd-tl-top-btn"
          aria-label="回到主贴顶部"
          title="回到主贴顶部"
          onClick={() => onJump(1)}
        >
          <IconArrowUpToLine size={15} />
        </button>

        <time
          className="gd-tl-start"
          dateTime={floors[0]?.createdAt}
          title={`话题开始 · ${formatFull(floors[0]?.createdAt)}`}
        >
          {formatMonthDay(floors[0]?.createdAt)}
        </time>

        <div
          className="gd-tl-track-wrap"
          data-dragging={isDragging ? 'true' : 'false'}
          data-return-near={origin !== null && Math.abs(originPercent - percent) < 22 ? 'true' : 'false'}
          style={
            {
              '--progress': `${percent}%`,
              '--origin-progress': `${originPercent}%`,
              '--readout-shift': percent < 50 ? '48px' : '-48px',
            } as React.CSSProperties
          }
        >
          <div
            className="gd-tl-rail"
            ref={railRef}
            tabIndex={0}
            role="slider"
            aria-label="跳转楼层"
            aria-valuemin={1}
            aria-valuemax={total}
            aria-valuenow={activeFloor}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={(e) => finishDrag(e, true)}
            onPointerCancel={(e) => finishDrag(e, false)}
            onKeyDown={handleSliderKeyDown}
          >
            <span className="gd-tl-thumb" />
          </div>

          {origin !== null && (
            <button
              type="button"
              className={`gd-return ${fading ? 'is-fading' : ''}`}
              onClick={onReturn}
              title={`返回第 ${origin} 楼原阅读位置`}
              aria-label={`返回第 ${origin} 楼原阅读位置`}
            >
              <span>返回</span>
            </button>
          )}

          <div className="gd-tl-readout">
            <details>
              <summary aria-label="输入楼层跳转">
                {activeFloor} / {total}
              </summary>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const target = Number(floorInput);
                  if (target >= 1 && target <= total) {
                    e.currentTarget.closest('details')!.open = false;
                    setFloorInput('');
                    onJump(target);
                  }
                }}
              >
                <input
                  type="number"
                  aria-label="目标楼层"
                  min={1}
                  max={total}
                  required
                  value={floorInput}
                  onChange={(e) => setFloorInput(e.target.value)}
                />
                <button type="submit">跳转</button>
              </form>
            </details>
            <time dateTime={activeDate}>{formatMonthDay(activeDate)}</time>
          </div>
        </div>

        <time
          className="gd-tl-latest"
          dateTime={latestActivity}
          title={`最后活动时间 · ${formatFull(latestActivity)}`}
        >
          {relativeLatest}
        </time>

        <div className="gd-tl-actions">
          <button
            type="button"
            className={`gd-tl-glass-btn gd-tl-hot-btn ${hotOnly ? 'is-active' : ''}`}
            aria-pressed={hotOnly}
            aria-label={hotOnly ? '查看全部 Gesture' : '只看热门 Gesture'}
            title={hotOnly ? '查看全部 Gesture' : '只看热门 Gesture'}
            onClick={onToggleHot}
          >
            <IconLayersFilled size={14} />
            <span>热门</span>
          </button>

          {canQuickReply && (
            <button
              type="button"
              className="gd-tl-glass-btn gd-tl-icon-btn"
              aria-label="发布到主帖"
              title="发布到主帖"
              onClick={onQuickReply}
            >
              <IconReplyFilled size={15} />
            </button>
          )}

          {canQuickReply && (
            <button
              type="button"
              className={`gd-tl-glass-btn gd-tl-icon-btn ${subscribed ? 'is-active' : ''}`}
              aria-pressed={subscribed}
              aria-label={subscribed ? '取消追踪主帖' : '追踪主帖'}
              title={subscribed ? '取消追踪主帖' : '追踪主帖'}
              onClick={onToggleSubscribe}
            >
              <IconBellFilled size={15} />
            </button>
          )}
        </div>
      </aside>

      {/* Mobile (<= 768px) Discourse Bottom-Center Floating Progress Pill */}
      <div className="gd-mobile-tl-dock">
        {origin !== null && (
          <button
            type="button"
            className={`gd-mobile-tl-return ${fading ? 'is-fading' : ''}`}
            onClick={onReturn}
            aria-label={`返回第 ${origin} 楼原阅读位置`}
          >
            返回 #{origin}
          </button>
        )}
        <button
          type="button"
          className="gd-mobile-tl-pill"
          aria-label={`楼层进度 ${activeFloor} / ${total}，点击展开时间轴`}
          aria-expanded={mobileSheetOpen}
          aria-haspopup="dialog"
          onClick={() => setMobileSheetOpen((v) => !v)}
        >
          <span className="gd-mobile-tl-pill__count">
            {activeFloor} / {total}
          </span>
          <span className="gd-mobile-tl-pill__bar" aria-hidden="true">
            <span style={{ width: `${pillFillPercent}%` }} />
          </span>
          <IconCaretUpFilled size={11} />
        </button>
      </div>

      {/* Mobile (<= 768px) Smooth Bottom Half-Screen Timeline Drawer */}
      {mobileSheetOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="gd-popover-anchor gd-mobile-tl-portal">
            <div
              className="gd-mobile-tl-backdrop"
              onClick={() => setMobileSheetOpen(false)}
              aria-hidden="true"
            />
            <section
              className="gd-mobile-tl-sheet"
              role="dialog"
              aria-modal="true"
              aria-label="楼层导航与快捷操作"
            >
              <div className="gd-mobile-tl-sheet__handle" aria-hidden="true" />

              <header className="gd-mobile-tl-sheet__head">
                <div className="gd-mobile-tl-sheet__title-group">
                  <strong>
                    {activeFloor} / {total}
                  </strong>
                  <time dateTime={activeDate}>{formatMonthDay(activeDate)}</time>
                </div>

                <div className="gd-mobile-tl-sheet__head-right">
                  <button
                    type="button"
                    className="gd-mobile-tl-top-jump"
                    onClick={() => {
                      onJump(1);
                      setMobileSheetOpen(false);
                    }}
                  >
                    <IconArrowUpToLine size={13} />
                    <span>首楼</span>
                  </button>
                  <button
                    type="button"
                    className="gd-mobile-tl-close"
                    aria-label="关闭楼层导航"
                    onClick={() => setMobileSheetOpen(false)}
                  >
                    <IconCloseBold size={14} />
                  </button>
                </div>
              </header>

              <div className="gd-mobile-tl-sheet__body">
                <div className="gd-mobile-tl-rail-col">
                  <span className="gd-mobile-tl-edge-date">{formatMonthDay(floors[0]?.createdAt)}</span>
                  <div
                    className="gd-tl-track-wrap gd-mobile-tl-track-wrap"
                    data-dragging={isDragging ? 'true' : 'false'}
                    style={{ '--progress': `${percent}%` } as React.CSSProperties}
                  >
                    <div
                      className="gd-tl-rail"
                      tabIndex={0}
                      role="slider"
                      aria-label="拖拽跳转楼层"
                      aria-valuemin={1}
                      aria-valuemax={total}
                      aria-valuenow={activeFloor}
                      onPointerDown={handlePointerDown}
                      onPointerMove={handlePointerMove}
                      onPointerUp={(e) => finishDrag(e, true)}
                      onPointerCancel={(e) => finishDrag(e, false)}
                      onKeyDown={handleSliderKeyDown}
                    >
                      <span className="gd-tl-thumb" />
                    </div>
                  </div>
                  <span className="gd-mobile-tl-edge-date">{relativeLatest}</span>
                </div>

                <form
                  className="gd-mobile-tl-jump-form"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const target = Number(floorInput);
                    if (target >= 1 && target <= total) {
                      setFloorInput('');
                      setMobileSheetOpen(false);
                      onJump(target);
                    }
                  }}
                >
                  <label htmlFor="gd-mobile-floor-input">直达指定楼层</label>
                  <div className="gd-mobile-tl-jump-row">
                    <input
                      id="gd-mobile-floor-input"
                      type="number"
                      min={1}
                      max={total}
                      placeholder={`1 - ${total}`}
                      value={floorInput}
                      onChange={(e) => setFloorInput(e.target.value)}
                    />
                    <button type="submit">跳转</button>
                  </div>
                </form>
              </div>

              <div className="gd-mobile-tl-sheet__actions">
                <button
                  type="button"
                  className={`gd-tl-glass-btn gd-mobile-sheet-btn ${hotOnly ? 'is-active' : ''}`}
                  aria-pressed={hotOnly}
                  onClick={() => {
                    onToggleHot();
                    setMobileSheetOpen(false);
                  }}
                >
                  <IconLayersFilled size={14} />
                  <span>热门</span>
                </button>

                {canQuickReply && (
                  <button
                    type="button"
                    className="gd-tl-glass-btn gd-mobile-sheet-btn"
                    onClick={() => {
                      setMobileSheetOpen(false);
                      onQuickReply();
                    }}
                  >
                    <IconReplyFilled size={14} />
                    <span>发布到主帖</span>
                  </button>
                )}

                {canQuickReply && (
                  <button
                    type="button"
                    className={`gd-tl-glass-btn gd-mobile-sheet-btn gd-mobile-sheet-btn--icon ${subscribed ? 'is-active' : ''}`}
                    aria-pressed={subscribed}
                    aria-label={subscribed ? '取消追踪主帖' : '追踪主帖'}
                    onClick={onToggleSubscribe}
                  >
                    <IconBellFilled size={15} />
                  </button>
                )}
              </div>
            </section>
          </div>,
          document.body,
        )}
    </>
  );
}
