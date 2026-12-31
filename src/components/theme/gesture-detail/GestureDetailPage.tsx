import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { BlogComment, CommentIdentity } from '../../../lib/comment-client';
import { IconArrowLeftBold } from './GestureIcons';
import { BOOST_LIMIT, normalizeStarterMessage, parseGestureHash } from '../../../lib/gesture-text';
import {
  deleteGestureNode,
  editGestureNode,
  extractOpTitle,
  fetchGestureDetail,
  getOrCreateGestureSessionToken,
  reactToGesture,
  publishToGesture,
  toggleGestureSubscription,
  type GestureDetailResponse,
  type GestureNode,
  type GestureReplyPayload,
} from '../../../lib/gesture-detail-client';
import { GestureHeaderZone } from './GestureHeaderZone';
import { GestureFloorCard } from './GestureFloorCard';
import { GestureRelatedAndTopicMap } from './GestureRelatedAndTopicMap';
import { GestureTimelineScroller } from './GestureTimelineScroller';
import { useGuestbookRecovery } from '../guestbook/useGuestbookRecovery';
import { GestureInlineReplyComposer } from './GestureInlineReplyComposer';

interface Props {
  gestureId: string;
  fallbackGesture?: BlogComment | null;
  fallbackReplies?: BlogComment[];
  onUnavailable: (id: string) => void;
  onSyncNewComment: (comment: BlogComment) => void;
  channels: readonly { id: string; label: string }[];
  identity: CommentIdentity | null;
  bookmarkedPostIds: string[];
  onToggleBookmark: (id: string, isOwn?: boolean) => void;
  onBackToList: () => void;
  onToast: (message: string) => void;
  onZoomImage: (src: string) => void;
}

const PAGE_SIZE = 40;
const EMPTY_NODES: GestureNode[] = [];

export function GestureDetailPage(props: Props) {
  return <GestureDetailThread key={`${props.gestureId}:${props.identity?.id || 'visitor'}`} {...props} />;
}

function GestureDetailThread({
  gestureId,
  channels,
  identity,
  bookmarkedPostIds,
  onToggleBookmark,
  onBackToList,
  onToast,
  onZoomImage,
  onSyncNewComment,
}: Props) {
  const [thread, setThread] = useState<GestureDetailResponse | null>(null);
  const [err, setErr] = useState('');
  const [hot, setHot] = useState(false);
  const [page, setPage] = useState(0);
  const [jump, setJump] = useState<{ floor: number; offset?: number; instant?: boolean } | null>(null);
  const [origin, setOrigin] = useState<{ floor: number; offset: number } | null>(null);
  const [fading, setFading] = useState(false);
  const [highlight, setHighlight] = useState(0);
  const [editor, setEditor] = useState<{ id: string; seq: number } | null>(null);
  const publishing = useRef(false);
  const trigger = useRef<HTMLElement | null>(null);
  const [visitorSessionToken, setVisitorSessionToken] = useState('');
  const [autoExpandSignal, setAutoExpandSignal] = useState<{ nodeId: string; seq: number } | null>(null);

  const reader = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLElement>(null);
  const restoreFrame = useRef(0);
  const expansionMemory = useRef(new Map<string, { parent: boolean; parentDepth?: number; children: boolean }>());
  const loadVersion = useRef(0);
  const viewed = useRef(false);

  // Keep the reader's sticky geometry in step with the existing site navigation.
  // All state lives on the reader; unmount/Astro swaps leave no document state behind.
  useLayoutEffect(() => {
    const nav = document.getElementById('nav');
    const measure = () => reader.current?.style.setProperty(
      '--gd-nav-height', `${nav?.getBoundingClientRect().height || 60}px`,
    );
    measure();
    const observer = new ResizeObserver(measure);
    if (nav) observer.observe(nav);
    window.addEventListener('resize', measure);
    return () => { observer.disconnect(); window.removeEventListener('resize', measure); };
  }, []);

  const rawOp = thread?.gesture;
  const op = useMemo(
    () => (rawOp ? { ...rawOp, message: normalizeStarterMessage(rawOp.id, rawOp.message) } : undefined),
    [rawOp],
  );
  const replies = useMemo(
    () =>
      (thread?.subGestures || EMPTY_NODES).map((node) => ({
        ...node,
        message: normalizeStarterMessage(node.id, node.message),
      })),
    [thread?.subGestures],
  );
  const floors = useMemo(() => (op ? [op, ...replies] : []), [op, replies]);

  const boostNodes = useMemo(() => {
    const parents = new Map(floors.map((floor) => [floor.id, floor]));
    return Object.values(thread?.boostsByGestureId || {}).flat().map((boost): GestureNode => {
      const parent = parents.get(boost.gestureId);
      return {
        id: boost.id,
        postSlug: 'guestbook',
        parentId: boost.gestureId,
        replyToId: boost.gestureId,
        quoteId: null,
        postType: 'boost',
        tag: parent?.tag || 'general',
        title: null,
        tags: [],
        floorIndex: parent?.floorIndex || 1,
        authorId: boost.userId,
        authorName: boost.authorName,
        authorAvatar: boost.authorAvatar,
        authorRole: 'reader',
        message: boost.content,
        likesCount: 0,
        reactions: { summary: {}, users: {} },
        status: 'published',
        createdAt: boost.createdAt,
        isOwn: Boolean(boost.isOwn || (identity?.id && identity.id === boost.userId)),
      };
    });
  }, [thread?.boostsByGestureId, floors, identity?.id]);

  const { byId, children } = useMemo(() => {
    const idMap = new Map([...floors, ...boostNodes].map((n) => [n.id, n]));
    const childMap = new Map<string, GestureNode[]>();
    for (const n of replies) {
      const parent = n.replyToId || n.parentId;
      if (!parent || !idMap.has(parent)) continue;
      if (!childMap.has(parent)) childMap.set(parent, []);
      childMap.get(parent)!.push(n);
    }
    return { byId: idMap, children: childMap };
  }, [floors, replies, boostNodes]);

  const isMine = (node: GestureNode) => Boolean(node.isOwn || (identity?.id && identity.id === node.authorId));
  const target = editor && byId.get(editor.id);

  const filtered = useMemo(
    () => (hot ? replies.filter((n) => n.likesCount >= 3 || children.has(n.id)) : replies),
    [hot, replies, children],
  );
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const activePage = Math.min(page, pages - 1);
  const slice = filtered.slice(activePage * PAGE_SIZE, (activePage + 1) * PAGE_SIZE);

  const refresh = useCallback(
    async (countView = false) => {
      const version = ++loadVersion.current;
      try {
        const data = await fetchGestureDetail(gestureId, countView);
        if (version === loadVersion.current) {
          if (data.ok && data.gesture) {
            setThread(data);
            setErr('');
          } else {
            setErr(data.error || '无法读取讨论');
          }
        }
        return data;
      } catch {
        if (version === loadVersion.current) setErr('讨论加载失败，请重试');
      }
    },
    [gestureId],
  );

  useEffect(() => {
    setVisitorSessionToken(getOrCreateGestureSessionToken());
  }, [identity?.token]);

  useEffect(() => {
    void refresh(!viewed.current);
    viewed.current = true;
    return () => {
      loadVersion.current += 1;
    };
  }, [refresh, identity?.token]);

  const go = useCallback(
    (floor: number, offset?: number, instant = false) => {
      let index = filtered.findIndex((n) => n.floorIndex === floor);
      if (floor > 1 && index < 0) {
        setHot(false);
        index = floor - 2;
      }
      setPage(floor === 1 ? 0 : Math.max(0, Math.floor(index / PAGE_SIZE)));
      setJump({ floor, offset, instant });
    },
    [filtered],
  );

  useLayoutEffect(() => {
    const route = parseGestureHash(location.hash);
    if (!route || (!route.postId && route.floor <= 1)) {
      window.scrollTo({ top: 0, behavior: 'instant' });
    }
  }, [gestureId]);

  useLayoutEffect(() => {
    if (!jump) return;
    const el = document.getElementById(`floor-${jump.floor}`);
    if (!el) return;
    cancelAnimationFrame(restoreFrame.current);
    if (jump.offset === undefined) {
      const behavior: ScrollBehavior =
        jump.instant || window.matchMedia('(prefers-reduced-motion: reduce)').matches
          ? 'instant'
          : 'smooth';
      if (jump.floor === 1) {
        window.scrollTo({ top: 0, behavior });
      } else {
        el.scrollIntoView({
          block: 'start',
          behavior,
        });
      }
    } else {
      const restore = () =>
        window.scrollTo({
          top: window.scrollY + el.getBoundingClientRect().top - jump.offset!,
          behavior: 'instant',
        });
      restore();
      restoreFrame.current = requestAnimationFrame(restore);
    }
    setHighlight(jump.floor);
    setJump(null);
  }, [jump, activePage, floors]);

  useEffect(() => () => cancelAnimationFrame(restoreFrame.current), []);

  const followHash = useRef(() => {});
  followHash.current = () => {
    if (!op) return;
    const route = parseGestureHash(location.hash);
    if (route?.id !== gestureId) return;
    const id = route.postId || thread?.legacyFloorIds?.[route.floor - 1];
    const target = id ? byId.get(id)?.floorIndex : route.floor;
    if (!target || target > floors.length) {
      onToast('该楼层已归档或删除');
      return;
    }
    if (target > 1 || route.floor > 1) go(target);
    else if (window.scrollY > 0) window.scrollTo({ top: 0, behavior: 'instant' });
  };

  useEffect(() => {
    if (!op) return;
    const handle = () => followHash.current();
    handle();
    window.addEventListener('hashchange', handle);
    return () => window.removeEventListener('hashchange', handle);
  }, [gestureId, Boolean(op)]);

  useEffect(() => {
    if (!highlight) return;
    const t = setTimeout(() => setHighlight(0), 1450);
    return () => clearTimeout(t);
  }, [highlight]);

  useEffect(() => {
    if (!fading) return;
    const t = setTimeout(() => {
      setOrigin(null);
      setFading(false);
    }, 220);
    return () => clearTimeout(t);
  }, [fading]);

  function crossJump(target: number, source: number) {
    const el = document.getElementById(`floor-${source}`);
    if (el && source !== target) {
      setOrigin({ floor: source, offset: el.getBoundingClientRect().top });
      setFading(false);
    }
    go(target);
  }

  function jumpAndExpandChildren(targetFloor: number, targetNodeId: string, sourceFloor: number) {
    const prev = expansionMemory.current.get(targetNodeId) || {
      parent: false,
      parentDepth: 0,
      children: false,
    };
    expansionMemory.current.set(targetNodeId, { ...prev, children: true });
    setAutoExpandSignal({ nodeId: targetNodeId, seq: Date.now() });
    crossJump(targetFloor, sourceFloor);
  }

  async function mutate(request: Promise<{ ok: boolean; error?: string }>, message?: string) {
    try {
      const result = await request;
      if (!result.ok) {
        onToast(result.error || '操作失败');
        return false;
      }
      await refresh();
      if (message) onToast(message);
      return true;
    } catch {
      onToast('网络异常，请重试');
      return false;
    }
  }

  async function copy(floor = 1) {
    const url =
      location.origin +
      '/guestbook/#gesture-' +
      gestureId +
      (floor > 1 ? `-floor-${floor}~${floors[floor - 1].id}` : '');
    try {
      await navigator.clipboard.writeText(url);
      onToast('链接已复制');
      return true;
    } catch {
      onToast('无法访问剪贴板');
      return false;
    }
  }

  function openReply(node: GestureNode) {
    if (publishing.current || isMine(node)) return;
    const active = document.activeElement;
    if (active instanceof HTMLElement && !active.closest('#detail-reply-composer')) trigger.current = active;
    setEditor((prev) => ({ id: node.id, seq: (prev?.seq ?? 0) + 1 }));
  }

  function closeEditor() {
    setEditor(null);
    trigger.current?.focus({ preventScroll: true });
  }

  async function submitReply(
    node: GestureNode,
    payload: GestureReplyPayload,
  ): Promise<boolean> {
    if (publishing.current || !editor || node.id !== editor.id || isMine(node)) return false;
    publishing.current = true;
    try {
      const res = await publishToGesture({
        ...payload,
        rootId: gestureId,
        replyToId: node.id,
        tag: op?.tag,
        identity,
      });
      if (!res.ok || (!res.subGesture && !res.boost)) {
        if (res.code === 'BOOST_CAP_REACHED') await refresh();
        onToast(res.error || '发布失败');
        return false;
      }
      if (res.boost) {
        await refresh();
        closeEditor();
        onToast('Boost 已发布');
        return true;
      }
      if (!res.subGesture) return false;
      onSyncNewComment({
        ...res.subGesture,
        showLocation: false,
        quote: res.subGesture.quote
          ? {
              id: res.subGesture.quote.id,
              authorName: res.subGesture.quote.authorName,
              text: res.subGesture.quote.excerpt,
            }
          : null,
      });
      const data = await refresh();
      const created = data?.subGestures?.find((node) => node.id === res.subGesture?.id);
      closeEditor();
      setHot(false);
      if (created?.floorIndex) {
        setPage(Math.floor((created.floorIndex - 2) / PAGE_SIZE));
        setJump({ floor: created.floorIndex });
      }
      onToast('Gesture 已发布');
      return true;
    } catch {
      onToast('发布失败，请重试');
      return false;
    } finally {
      publishing.current = false;
    }
  }

  function toggleSubscription() {
    if (op && !isMine(op)) {
      void mutate(toggleGestureSubscription({ gestureId, identity }), thread?.subscribed ? '已取消追踪' : '已追踪此 Gesture');
    }
  }

  function renderFloor(
    node: GestureNode,
    body: string,
    nextFloorId: string | null = null,
  ) {
    const floor = node.floorIndex!;
    const user = identity?.id || visitorSessionToken;
    const own = isMine(node);
    return (
      <GestureFloorCard
        key={node.id}
        node={node}
        rootId={op?.id || gestureId}
        nextFloorId={nextFloorId}
        floorIndex={floor}
        isOp={floor === 1}
        bodyMarkdown={body}
        boosts={(thread?.boostsByGestureId?.[node.id] || []).map((boost) => ({
          ...boost, isOwn: byId.get(boost.id)?.isOwn,
        }))}
        directReplies={children.get(node.id) || []}
        childrenMap={children}
        byId={byId}
        replyParentNode={byId.get(node.replyToId || node.parentId || '') || null}
        quotedNode={byId.get(node.quoteId || '') || null}
        isHighlighted={highlight === floor}
        isBookmarked={!own && bookmarkedPostIds.includes(node.id)}
        isOwn={own}
        isSubscribed={Boolean(thread?.subscribed)}
        onToggleSubscribe={floor === 1 && !own ? toggleSubscription : undefined}
        onToast={onToast}
        canManage={
          node.canManage ??
          (identity?.role === 'admin' || Boolean(identity?.id && identity.id === node.authorId))
        }
        currentUserReaction={node.reactions?.users[user]}
        forceExpandChildrenSeq={autoExpandSignal?.nodeId === node.id ? autoExpandSignal.seq : 0}
        initialExpansion={expansionMemory.current.get(node.id)}
        onRememberExpansion={(state) => expansionMemory.current.set(node.id, state)}
        onReact={async (id, emoji) => {
          if (!own && id === node.id) await mutate(reactToGesture({ id, emoji, identity }));
        }}
        onReplyFloor={openReply}
        onReplyBoost={(boost) => {
          const target = byId.get(boost.id);
          if (target) openReply(target);
        }}
        onJumpToFloor={crossJump}
        onJumpAndExpandChildren={jumpAndExpandChildren}
        onCopyLink={copy}
        onToggleBookmark={(id) => onToggleBookmark(id, own)}
        onZoomImage={(image) => onZoomImage(image.currentSrc || image.src)}
        onEditSave={(id, message, title) =>
          mutate(editGestureNode({ id, message, title, identity }), '修改已保存')
        }
        onDelete={async (id) => {
          if (!window.confirm('确认删除此内容？')) return;
          try {
            const r = await deleteGestureNode({ id, identity });
            if (r.ok) {
              onToast('已删除');
              if (id === gestureId) onBackToList();
              else await refresh();
            } else {
              onToast(r.error || '删除失败');
            }
          } catch {
            onToast('删除失败');
          }
        }}
      />
    );
  }

  const safeRelatedLinks = useMemo(() => {
    const list = thread?.relatedLinks || [];
    if (!op || op.id !== 'pinned_welcome_official') return list;
    // Defensive guard against stale caches emitting legacy fake starter links
    const fakeUrls = new Set([
      '/posts/content-formats-and-markup-mastery/',
      '/community/identity-levels-and-badges/',
    ]);
    const hasRealRefInThread = [op, ...replies].some(
      (n) =>
        n.message.includes('/posts/content-formats-and-markup-mastery/') ||
        n.message.includes('/community/identity-levels-and-badges/'),
    );
    return hasRealRefInThread ? list : list.filter((l) => !fakeUrls.has(l.url));
  }, [thread?.relatedLinks, op, replies]);

  const backButton = (
    <button type="button" className="gd-back-btn" onClick={onBackToList}>
      <IconArrowLeftBold size={15} />
      <span>返回 Gesture 列表</span>
    </button>
  );

  if (!op || !thread) {
    return (
      <div className="gd-detail-root" ref={reader} data-gesture-reading="true">
        <div className="gd-detail-shell">
          <div className="gd-topbar">{backButton}</div>
          <div className="gd-detail-grid">
            <main className="gd-reading-canvas">
              <p className="gd-empty-box" role="status">
                {err || '正在加载讨论…'}{' '}
                {err && (
                  <button type="button" onClick={() => refresh(false)}>
                    重试
                  </button>
                )}
              </p>
            </main>
          </div>
        </div>
      </div>
    );
  }

  const title = extractOpTitle(op);

  return (
    <div className="gd-detail-root" ref={reader} data-gesture-reading="true">
      <div className="gd-detail-shell">
        <div className="gd-topbar">{backButton}</div>

        <div className="gd-detail-grid">
          <main className="gd-reading-canvas" ref={content} data-detail-loaded="true">
            {err && (
              <p className="gd-error-banner" role="status">
                {err}{' '}
                <button type="button" onClick={() => refresh(false)}>
                  重试
                </button>
              </p>
            )}

            <GestureHeaderZone
              title={title.title}
              isPinned={op.status === 'pinned'}
              channelLabel={channels.find((c) => c.id === op.tag)?.label || ''}
              staticTags={op.tags}
            />

            {renderFloor(
              op,
              title.bodyWithoutLeadingHeading,
              activePage === 0 ? (slice[0]?.id ?? null) : null,
            )}

            {thread.topicMap && (
              <GestureRelatedAndTopicMap
                relatedLinks={safeRelatedLinks}
                topicMap={thread.topicMap}
                gesture={op}
                subGestures={replies}
              />
            )}

            {hot && filtered.length === 0 && <p className="gd-empty-box">暂无热门 Gesture</p>}

            {slice.map((n, idx) =>
              renderFloor(
                n,
                n.message,
                slice[idx + 1]?.id ?? null,
              ),
            )}

            {pages > 1 && (
              <nav className="gd-pages" aria-label="Gesture 分页">
                <button
                  type="button"
                  disabled={activePage === 0}
                  onClick={() => go(filtered[(activePage - 1) * PAGE_SIZE].floorIndex!)}
                >
                  上一页
                </button>
                <span>
                  {activePage + 1} / {pages}
                </span>
                <button
                  type="button"
                  disabled={activePage === pages - 1}
                  onClick={() => go(filtered[(activePage + 1) * PAGE_SIZE].floorIndex!)}
                >
                  下一页
                </button>
              </nav>
            )}

          </main>

          <GestureTimelineScroller
            content={content}
            floors={floors}
            page={hot ? -(activePage + 1) : activePage}
            latest={thread.topicMap?.latestReplyAt || op.createdAt}
            origin={origin?.floor ?? null}
            fading={fading}
            hotOnly={hot}
            subscribed={Boolean(thread.subscribed)}
            canQuickReply={!isMine(op)}
            onToggleHot={() => {
              setHot((prev) => !prev);
              setPage(0);
            }}
            onQuickReply={() => openReply(op)}
            onToggleSubscribe={toggleSubscription}
            onJump={go}
            onReturn={() => {
              if (origin) {
                go(origin.floor, origin.offset, true);
                setFading(true);
              }
            }}
          />
        </div>
      </div>
      {editor && target && !isMine(target) && (
        <GestureInlineReplyComposer
          key={`${identity?.id || 'visitor'}:${target.id}`}
          draftKey={`gesture-reply-draft:${identity?.id || 'visitor'}:${gestureId}:${target.id}`}
          replyTarget={target}
          boostCount={thread.boostsByGestureId?.[target.id]?.length ?? 0}
          openSequence={editor.seq}
          boostLimit={op.boostLimit ?? BOOST_LIMIT}
          onClose={closeEditor}
          onToast={onToast}
          onSubmit={(payload) => submitReply(target, payload)}
        />
      )}
    </div>
  );
}
