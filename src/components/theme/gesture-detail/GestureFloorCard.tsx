import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Rocket } from 'lucide-react';
import { gestureTimestamp } from '../../../lib/gesture-text';
import {
  formatMonthDay,
  resolveAuthorBadges,
  type GestureBoost,
  type GestureNode,
} from '../../../lib/gesture-detail-client';
import { renderGestureMarkdown } from '../../../lib/gesture-markdown';
import { GestureAvatar } from './GestureAvatar';
import {
  IconBellFilled,
  IconBookmarkFilled,
  IconCaretDownFilled,
  IconCaretUpFilled,
  IconCheckBold,
  IconFlagFilled,
  IconLinkBold,
  IconMoreDotsFilled,
  IconPencilFilled,
  IconReplyFilled,
  IconShareForwardFilled,
  IconTrashFilled,
} from './GestureIcons';
import { EmojiReactionCluster } from './EmojiReactionCluster';
import { GestureBoostSection } from './GestureBoostSection';
import { QuoteEmbedCard } from './QuoteEmbedCard';
import { GestureReplyContext } from './GestureReplyContext';

interface GestureFloorCardProps {
  node: GestureNode;
  rootId: string;
  nextFloorId?: string | null;
  isOp: boolean;
  floorIndex: number;
  bodyMarkdown: string;
  boosts: GestureBoost[];
  directReplies: GestureNode[];
  onReplyBoost: (boost: GestureBoost) => void;
  childrenMap: Map<string, GestureNode[]>;
  byId?: Map<string, GestureNode>;
  replyParentNode: GestureNode | null;
  quotedNode: GestureNode | null;
  isHighlighted: boolean;
  isBookmarked: boolean;
  isOwn: boolean;
  canManage: boolean;
  currentUserReaction?: string | null;
  forceExpandChildrenSeq?: number;
  initialExpansion?: { parent: boolean; parentDepth?: number; children: boolean };
  onRememberExpansion: (state: { parent: boolean; parentDepth?: number; children: boolean }) => void;
  onReact: (nodeId: string, emoji: string) => void;
  onReplyFloor: (node: GestureNode) => void;
  isSubscribed?: boolean;
  onToggleSubscribe?: () => void;
  onJumpToFloor: (targetFloorIndex: number, originFloorIndex: number) => void;
  onJumpAndExpandChildren?: (targetFloorIndex: number, targetNodeId: string, originFloorIndex: number) => void;
  onToggleBookmark: (nodeId: string) => void;
  onEditSave: (nodeId: string, newMessage: string, newTitle?: string) => Promise<boolean>;
  onDelete: (nodeId: string) => Promise<void>;
  onCopyLink: (floorIndex: number, isOp: boolean) => Promise<boolean>;
  onToast: (message: string) => void;
  onZoomImage: (image: HTMLImageElement) => void;
}

export function GestureFloorCard({
  node,
  rootId,
  nextFloorId = null,
  isOp,
  floorIndex,
  bodyMarkdown,
  boosts,
  directReplies,
  onReplyBoost,
  childrenMap,
  byId,
  replyParentNode,
  quotedNode,
  isHighlighted,
  isBookmarked,
  isOwn,
  canManage,
  currentUserReaction,
  forceExpandChildrenSeq = 0,
  initialExpansion,
  onRememberExpansion,
  onReact,
  onReplyFloor,
  isSubscribed = false,
  onToggleSubscribe,
  onJumpToFloor,
  onJumpAndExpandChildren,
  onToggleBookmark,
  onEditSave,
  onDelete,
  onCopyLink,
  onToast,
  onZoomImage,
}: GestureFloorCardProps) {
  const [parentChainDepth, setParentChainDepth] = useState(
    initialExpansion?.parentDepth || (initialExpansion?.parent ? 1 : 0),
  );
  const [directRepliesExpanded, setDirectRepliesExpanded] = useState(initialExpansion?.children || false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [copiedJustNow, setCopiedJustNow] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [editDraft, setEditDraft] = useState(node.message);
  const [editTitleDraft, setEditTitleDraft] = useState(node.title || '');
  const [editSaving, setEditSaving] = useState(false);

  const replyBodyAnchorRef = useRef<HTMLDivElement | null>(null);
  const pendingBeforeTopRef = useRef<number | null>(null);
  const directToggleRef = useRef<HTMLButtonElement | null>(null);
  const pendingDirectTopRef = useRef<number | null>(null);
  const restoreDirectFocusRef = useRef(false);
  const moreMenuRef = useRef<HTMLDivElement | null>(null);

  const renderedBody = useMemo(
    () => ({ __html: renderGestureMarkdown(bodyMarkdown, true) }),
    [bodyMarkdown],
  );
  const badges = resolveAuthorBadges(node);
  const editCount = Number(node.editCount || 0);
  const parentExpanded = parentChainDepth > 0;
  const showReplyTargetBadge =
    !isOp && Boolean(replyParentNode && replyParentNode.id !== rootId);

  // The next floor already shows the only direct reply.
  const isSingleReplyDirectlyBelow =
    directReplies.length === 1 &&
    (directReplies[0].floorIndex === floorIndex + 1 ||
      (Boolean(nextFloorId) && directReplies[0].id === nextFloorId));
  const showDirectRepliesToggle = directReplies.length > 0 && !isSingleReplyDirectlyBelow;

  const { parentChainNodes, nextAncestor } = useMemo(() => {
    if (parentChainDepth <= 0) {
      return { parentChainNodes: [] as GestureNode[], nextAncestor: null as GestureNode | null };
    }
    const chain: GestureNode[] = [];
    const visited = new Set<string>([node.id]);
    let cursor: GestureNode | null = replyParentNode;
    while (cursor && chain.length < parentChainDepth && !visited.has(cursor.id)) {
      visited.add(cursor.id);
      chain.push(cursor);
      if (cursor.id === rootId) {
        cursor = null;
        break;
      }
      const nextId = cursor.replyToId || cursor.parentId || '';
      cursor = nextId && byId ? byId.get(nextId) || null : null;
    }
    const chronologicalChain = chain.reverse();
    const oldest = chronologicalChain[0];
    let candidateAncestor: GestureNode | null = null;
    if (oldest && oldest.id !== rootId) {
      const parentId = oldest.replyToId || oldest.parentId || '';
      const maybe = parentId && byId ? byId.get(parentId) || null : null;
      if (maybe && !visited.has(maybe.id)) {
        candidateAncestor = maybe;
      }
    }
    return { parentChainNodes: chronologicalChain, nextAncestor: candidateAncestor };
  }, [parentChainDepth, node.id, replyParentNode, rootId, byId]);

  useEffect(() => {
    onRememberExpansion({
      parent: parentExpanded,
      parentDepth: parentChainDepth,
      children: directRepliesExpanded,
    });
  }, [parentExpanded, parentChainDepth, directRepliesExpanded, onRememberExpansion]);

  useEffect(() => {
    if (forceExpandChildrenSeq && showDirectRepliesToggle) {
      setDirectRepliesExpanded(true);
    }
  }, [forceExpandChildrenSeq, showDirectRepliesToggle]);

  useEffect(() => {
    if (!moreMenuOpen) return;
    const trigger = moreMenuRef.current?.querySelector<HTMLButtonElement>('[aria-label="更多操作"]');
    if (trigger?.matches(':focus-visible')) {
      moreMenuRef.current?.querySelector<HTMLElement>('.gd-more-drawer__items button, .gd-more-drawer__items a')?.focus({ preventScroll: true });
    }
    // Collapse after the other control receives its click so the row cannot move under the pointer.
    const onOutsideClick = (event: MouseEvent) => {
      if (!moreMenuRef.current?.contains(event.target as Node)) {
        setMoreMenuOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMoreMenuOpen(false);
        trigger?.focus({ preventScroll: true });
      }
    };
    document.addEventListener('click', onOutsideClick, true);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('click', onOutsideClick, true);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [moreMenuOpen]);

  // Instant scroll compensation when nested 1-to-1 parent floor collapses
  useLayoutEffect(() => {
    if (parentChainDepth === 0 && pendingBeforeTopRef.current !== null) {
      const beforeTop = pendingBeforeTopRef.current;
      pendingBeforeTopRef.current = null;
      const anchor = replyBodyAnchorRef.current;
      if (anchor && typeof window !== 'undefined') {
        const afterTop = anchor.getBoundingClientRect().top;
        const delta = afterTop - beforeTop;
        if (Math.abs(delta) > 0.5) {
          window.scrollBy({ top: delta, behavior: 'instant' as ScrollBehavior });
        }
      }
    }
  }, [parentChainDepth]);

  useLayoutEffect(() => {
    if (!directRepliesExpanded && pendingDirectTopRef.current !== null) {
      const before = pendingDirectTopRef.current;
      pendingDirectTopRef.current = null;
      const shouldFocus = restoreDirectFocusRef.current;
      restoreDirectFocusRef.current = false;
      const toggle = directToggleRef.current;
      if (toggle) {
        window.scrollBy({ top: toggle.getBoundingClientRect().top - before, behavior: 'instant' });
        if (shouldFocus) {
          toggle.focus({ preventScroll: true });
        }
      }
    }
  }, [directRepliesExpanded]);

  const toggleNestedParent = () => {
    if (parentExpanded) {
      const anchor = replyBodyAnchorRef.current;
      if (anchor) {
        const top = anchor.getBoundingClientRect().top;
        pendingBeforeTopRef.current = top >= 112 && top < window.innerHeight - 80 ? top : 120;
      }
      setParentChainDepth(0);
    } else {
      setParentChainDepth(1);
    }
  };

  useEffect(() => {
    if (!copiedJustNow) return;
    const timer = setTimeout(() => setCopiedJustNow(false), 1800);
    return () => clearTimeout(timer);
  }, [copiedJustNow]);

  const handleCopyFloorLink = async () => setCopiedJustNow(await onCopyLink(floorIndex, isOp));

  const handleShare = async () => {
    const url = location.origin + '/guestbook/#gesture-' + rootId + (floorIndex > 1 ? `-floor-${floorIndex}~${node.id}` : '');
    setMoreMenuOpen(false);
    try {
      if (navigator.share) {
        await navigator.share({ title: node.title || 'Gesture', text: `${node.authorName}: ${node.message.replace(/\s+/gu, ' ').slice(0, 180)}`, url });
      } else {
        const ok = await onCopyLink(floorIndex, isOp);
        if (!ok) return;
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return;
      onToast('分享失败，请重试');
    }
  };

  const handleBodyClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    if (target instanceof HTMLImageElement) {
      target.focus({ preventScroll: true });
      onZoomImage(target);
    }
  };

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editDraft.trim() || editSaving) return;
    setEditSaving(true);
    const ok = await onEditSave(node.id, editDraft.trim(), isOp ? editTitleDraft.trim() : undefined);
    setEditSaving(false);
    if (ok) {
      setIsEditing(false);
      setMoreMenuOpen(false);
    }
  };

  return (
    <article
      id={`floor-${floorIndex}`}
      aria-label={`第 ${floorIndex} 楼 · ${node.authorName} 的 Gesture`}
      data-gesture-id={node.id}
      data-floor-index={floorIndex}
      className={`gd-floor-article ${isOp ? 'is-op-floor' : 'is-sub-floor'} ${isHighlighted ? 'is-jump-highlighted' : ''}`}
    >
      {/* Dual-axis body region: avatar sticks only until right above action bar */}
      <div className="gd-floor-main">
        <div className="gd-avatar-rail">
          <GestureAvatar
            name={node.authorName}
            avatar={node.authorAvatar}
            size={48}
            isOwner={badges.isOwner}
          />
        </div>

        <div className="gd-content-col">
          <div className="gd-author-bar">
            <div className="gd-author-badges">
              <span className="gd-author-name">{node.authorName || '访客'}</span>
              {badges.roleLabel && <span className="gd-role-badge">{badges.roleLabel}</span>}
              {badges.levelLabel && <span className="gd-level-badge">{badges.levelLabel}</span>}
            </div>

            <div className="gd-author-meta-right">
              {showReplyTargetBadge && replyParentNode && (
                <button
                  type="button"
                  className={`gd-reply-target-pill ${parentExpanded ? 'is-expanded' : ''}`}
                  onClick={toggleNestedParent}
                  title={parentExpanded ? '收起关联楼层' : `原地展开 ${replyParentNode.authorName} 的楼层`}
                  aria-expanded={parentExpanded}
                >
                  <IconShareForwardFilled size={12} />
                  <GestureAvatar
                    name={replyParentNode.authorName}
                    avatar={replyParentNode.authorAvatar}
                    size={16}
                    isOwner={replyParentNode.authorRole === 'admin'}
                  />
                  <span>{replyParentNode.authorName}</span>
                </button>
              )}

              {editCount > 0 && (
                <span className="gd-edit-count-badge" title={`已编辑 ${editCount} 次`}>
                  <span>{editCount}</span>
                  <IconPencilFilled size={11} />
                  <span className="gd-meta-dot" aria-hidden="true">·</span>
                </span>
              )}

              <time
                className="gd-first-date"
                dateTime={node.createdAt}
                title={new Date(gestureTimestamp(node.createdAt)).toLocaleString('zh-CN')}
              >
                {formatMonthDay(node.createdAt)}
              </time>
            </div>
          </div>

          {parentExpanded && parentChainNodes.length > 0 && (
            <GestureReplyContext
              variant="parent"
              nodes={parentChainNodes}
              origin={floorIndex}
              nextAncestor={nextAncestor}
              onExpandAncestor={() => setParentChainDepth((d) => d + 1)}
              onJump={onJumpToFloor}
              onCollapse={toggleNestedParent}
            />
          )}

          {(node.replyToBoost || node.quote || quotedNode) && (
            <QuoteEmbedCard
              quote={
                node.replyToBoost || node.quote || {
                  id: quotedNode!.id,
                  authorName: quotedNode!.authorName,
                  excerpt: quotedNode!.message.slice(0, 100),
                }
              }
              quotedNode={node.replyToBoost ? replyParentNode : quotedNode}
              currentFloorIndex={floorIndex}
              onJumpToFloor={onJumpToFloor}
            />
          )}

          {isEditing ? (
            <form className="gd-inline-edit-form" onSubmit={handleEditSubmit}>
              {isOp && (
                <input
                  type="text"
                  value={editTitleDraft}
                  onChange={(e) => setEditTitleDraft(e.target.value)}
                  placeholder="贴文主标题"
                  className="gd-inline-edit-title"
                />
              )}
              <textarea
                rows={4}
                value={editDraft}
                onChange={(e) => setEditDraft(e.target.value)}
                className="gd-inline-edit-textarea"
              />
              <div className="gd-inline-edit-actions">
                <button
                  type="button"
                  className="gd-inline-cancel-btn"
                  onClick={() => {
                    setIsEditing(false);
                    setEditDraft(node.message);
                  }}
                >
                  取消
                </button>
                <button
                  type="submit"
                  disabled={!editDraft.trim() || editSaving}
                  className="gd-inline-save-btn"
                >
                  {editSaving ? '保存中...' : '保存修改'}
                </button>
              </div>
            </form>
          ) : (
            <div
              ref={replyBodyAnchorRef}
              className="gd-markdown-body gd-floor-markdown"
              onClick={handleBodyClick}
              onKeyDown={(e) => {
                if (e.target instanceof HTMLImageElement && (e.key === 'Enter' || e.key === ' ')) {
                  e.preventDefault();
                  onZoomImage(e.target);
                }
              }}
              dangerouslySetInnerHTML={renderedBody}
            />
          )}
        </div>
      </div>

      {/* Actions share the author's content axis; mobile uses the full text width. */}
      <div className="gd-zone4-action-bar">
        <div className="gd-zone4-left">
          <EmojiReactionCluster
            mode="summary"
            summary={node.reactions?.summary}
            details={node.reactions?.details}
            totalLikes={node.likesCount || 0}
            userReaction={currentUserReaction}
            onReact={isOwn ? undefined : (emoji) => onReact(node.id, emoji)}
          />

          {showDirectRepliesToggle && (
            <button
              type="button"
              ref={directToggleRef}
              className={`gd-direct-replies-btn ${directRepliesExpanded ? 'is-expanded' : ''}`}
              onClick={(e) => {
                setDirectRepliesExpanded((prev) => !prev);
                if (e.detail > 0) e.currentTarget.blur();
              }}
              aria-expanded={directRepliesExpanded}
            >
              <span>{directReplies.length} 条回复</span>
              {directRepliesExpanded ? <IconCaretUpFilled size={12} /> : <IconCaretDownFilled size={12} />}
            </button>
          )}
        </div>

        <div className="gd-zone4-right">
          {!isOwn && (
            <EmojiReactionCluster
              mode="trigger"
              summary={node.reactions?.summary}
              details={node.reactions?.details}
              totalLikes={node.likesCount || 0}
              userReaction={currentUserReaction}
              onReact={(emoji) => onReact(node.id, emoji)}
            />
          )}

          <button
            type="button"
            className={`gd-icon-btn ${copiedJustNow ? 'is-success' : ''}`}
            onClick={handleCopyFloorLink}
            title="复制 Gesture 链接"
            aria-label="复制 Gesture 链接"
          >
            {copiedJustNow ? <IconCheckBold size={15} /> : <IconLinkBold size={15} />}
          </button>

          {!isOwn && boosts.length === 0 && (
            <button type="button" className="gd-icon-btn gd-boost-trigger" title="发布 Boost"
              aria-label="发布 Boost" onClick={() => onReplyFloor(node)}>
              <Rocket size={16} fill="currentColor" />
            </button>
          )}

          <div ref={moreMenuRef} className="gd-more-drawer"
            onBlur={(event) => {
              if (event.relatedTarget instanceof HTMLElement && event.relatedTarget.matches(':focus-visible') &&
                  !event.currentTarget.contains(event.relatedTarget)) setMoreMenuOpen(false);
            }}>
            {moreMenuOpen && (
              <div className="gd-more-drawer__tray" id={`gesture-actions-${node.id}`}>
                <div className="gd-more-drawer__items" role="group" aria-label="更多 Gesture 操作">
                  {!isOwn && (
                    <>
                      <a
                        className="gd-icon-btn"
                        href="/community/reporting-and-appeals/"
                        target="_blank"
                        rel="noopener noreferrer"
                        tabIndex={0}
                        title="举报 Gesture"
                        aria-label="举报 Gesture"
                      >
                        <IconFlagFilled size={14} />
                      </a>
                      <button
                        type="button"
                        className={`gd-icon-btn ${isBookmarked ? 'is-bookmarked' : ''}`}
                        onClick={() => {
                          onToggleBookmark(node.id);
                          setMoreMenuOpen(false);
                        }}
                        title={isBookmarked ? '移出书签' : '加入书签'}
                        aria-label={isBookmarked ? '移出书签' : '加入书签'}
                        aria-pressed={isBookmarked}
                      >
                        <IconBookmarkFilled size={14} />
                      </button>
                      {isOp && onToggleSubscribe && (
                        <button
                          type="button"
                          className={`gd-icon-btn ${isSubscribed ? 'is-active' : ''}`}
                          onClick={() => {
                            onToggleSubscribe();
                            setMoreMenuOpen(false);
                          }}
                          title={isSubscribed ? '取消追踪 Gesture' : '追踪 Gesture'}
                          aria-label={isSubscribed ? '取消追踪 Gesture' : '追踪 Gesture'}
                          aria-pressed={isSubscribed}
                        >
                          <IconBellFilled size={14} />
                        </button>
                      )}
                    </>
                  )}
                  <button
                    type="button"
                    className="gd-icon-btn"
                    onClick={handleShare}
                    title="分享 Gesture"
                    aria-label="分享 Gesture"
                  >
                    <IconShareForwardFilled size={14} />
                  </button>
                  {canManage && (
                    <>
                      <button
                        type="button"
                        className="gd-icon-btn"
                        onClick={() => {
                          setEditDraft(node.message);
                          setEditTitleDraft(node.title || '');
                          setIsEditing((prev) => !prev);
                          setMoreMenuOpen(false);
                        }}
                        title="编辑 Gesture"
                        aria-label="编辑 Gesture"
                      >
                        <IconPencilFilled size={14} />
                      </button>
                      <button
                        type="button"
                        className="gd-icon-btn is-danger"
                        onClick={() => {
                          setMoreMenuOpen(false);
                          onDelete(node.id);
                        }}
                        title="删除 Gesture"
                        aria-label="删除 Gesture"
                      >
                        <IconTrashFilled size={14} />
                      </button>
                    </>
                  )}
                </div>
              </div>
            )}

            <button
              type="button"
              className={`gd-icon-btn ${moreMenuOpen ? 'is-active' : ''}`}
              onClick={() => setMoreMenuOpen((prev) => !prev)}
              title="更多操作"
              aria-expanded={moreMenuOpen}
              aria-controls={moreMenuOpen ? `gesture-actions-${node.id}` : undefined}
              aria-label="更多操作"
            >
              <IconMoreDotsFilled size={16} />
            </button>
          </div>

          {!isOwn && (
            <button
              type="button"
              className="gd-icon-btn is-reply-primary"
              onClick={() => onReplyFloor(node)}
              title={isOp ? '发布到主帖' : '发布到该楼层'}
              aria-label={isOp ? '发布到主帖' : '发布到该楼层'}
            >
              <IconReplyFilled size={15} />
              <span>发布</span>
            </button>
          )}
        </div>
      </div>


      {/* Boost follows the shared content axis and wraps within the reading column. */}
      <GestureBoostSection
        boosts={boosts}
        floorIndex={floorIndex}
        childrenMap={childrenMap}
        onReply={onReplyBoost}
        onBoost={isOwn ? undefined : () => onReplyFloor(node)}
        onJump={onJumpToFloor}
        onJumpAndExpandChildren={onJumpAndExpandChildren}
      />

      {/* Direct replies keep one flat context level on the shared content axis. */}
      {showDirectRepliesToggle && directRepliesExpanded && (
        <GestureReplyContext
          variant="children"
          nodes={directReplies}
          origin={floorIndex}
          childrenMap={childrenMap}
          onJump={onJumpToFloor}
          onJumpAndExpandChildren={onJumpAndExpandChildren}
          onCollapse={() => {
            restoreDirectFocusRef.current = Boolean(
              document.activeElement instanceof HTMLElement &&
                document.activeElement.matches(':focus-visible'),
            );
            pendingDirectTopRef.current = Math.max(
              120,
              directToggleRef.current?.getBoundingClientRect().top || 120,
            );
            setDirectRepliesExpanded(false);
          }}
        />
      )}
    </article>
  );
}
