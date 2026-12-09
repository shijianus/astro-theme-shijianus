import { useMemo, useState } from 'react';
import { renderGestureMarkdown } from '../../../lib/gesture-markdown';
import { gestureTimestamp } from '../../../lib/gesture-text';
import { formatMonthDay, type GestureNode } from '../../../lib/gesture-detail-client';
import { GestureAvatar } from './GestureAvatar';
import {
  IconArrowDownBold,
  IconArrowUpBold,
  IconCaretDownFilled,
  IconCaretUpFilled,
  IconShareForwardFilled,
} from './GestureIcons';

interface Props {
  nodes: GestureNode[];
  origin: number;
  variant?: 'parent' | 'children';
  childrenMap?: Map<string, GestureNode[]>;
  nextAncestor?: GestureNode | null;
  onExpandAncestor?: () => void;
  onJump: (target: number, origin: number) => void;
  onJumpAndExpandChildren?: (targetFloor: number, targetNodeId: string, origin: number) => void;
  onCollapse: () => void;
}

/**
 * Bidirectional reply context (permanently locked to Depth = 1, zero horizontal recursive staircase):
 * - variant="parent" (1-to-1 ancestor trace): vertical flat stack [A, B, C] sharing one 1px vertical rail down to bottom [▾]
 * - variant="children" (1-to-N direct replies): chronological replies sharing one 1px vertical rail down to bottom [▴];
 *   follow-up replies jump to the target floor in the main stream instead of nesting inline.
 */
export function GestureReplyContext({
  nodes,
  origin,
  variant = 'children',
  childrenMap,
  nextAncestor = null,
  onExpandAncestor,
  onJump,
  onJumpAndExpandChildren,
  onCollapse,
}: Props) {
  const [limit, setLimit] = useState(8);

  const chronological = useMemo(
    () =>
      [...nodes].sort(
        (a, b) =>
          Date.parse(gestureTimestamp(a.createdAt)) - Date.parse(gestureTimestamp(b.createdAt)) ||
          a.id.localeCompare(b.id),
      ),
    [nodes],
  );

  const isParent = variant === 'parent';
  const JumpIcon = isParent ? IconArrowUpBold : IconArrowDownBold;
  const visibleNodes = isParent ? nodes : chronological.slice(0, limit);

  return (
    <div
      className={`gd-reply-context is-${variant}`}
      aria-label={isParent ? '关联楼层' : '直接关联的 SubGesture'}
    >
      {visibleNodes.map((node, idx) => {
        const nestedCount = !isParent && childrenMap ? (childrenMap.get(node.id)?.length || 0) : 0;

        return (
          <section key={node.id} className="gd-context-entry">
            <div className="gd-context-rail">
              <div className="gd-context-avatar-stack">
                <GestureAvatar
                  name={node.authorName}
                  avatar={node.authorAvatar}
                  size={32}
                  isOwner={node.authorRole === 'admin'}
                />
              </div>
            </div>

            <div className="gd-context-content">
              <div className="gd-context-heading">
                <strong>{node.authorName}</strong>
                <time dateTime={node.createdAt}>{formatMonthDay(node.createdAt)}</time>
                {isParent && (
                  <div className="gd-context-heading__actions">
                    {idx === 0 && nextAncestor && onExpandAncestor && (
                      <button
                        type="button"
                        className="gd-context-ancestor-btn"
                        onClick={onExpandAncestor}
                        aria-label={`继续展开上一级父楼 ${nextAncestor.authorName}`}
                        title={`继续展开上一级父楼 ${nextAncestor.authorName}`}
                      >
                        <IconShareForwardFilled size={12} />
                        <GestureAvatar
                          name={nextAncestor.authorName}
                          avatar={nextAncestor.authorAvatar}
                          size={16}
                          isOwner={nextAncestor.authorRole === 'admin'}
                        />
                        <span>{nextAncestor.authorName}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      className="gd-context-jump-btn"
                      onClick={() => onJump(node.floorIndex!, origin)}
                      aria-label={`跳至第 ${node.floorIndex} 楼贴文`}
                    >
                      <JumpIcon size={12} />
                      <span>跳至贴文</span>
                    </button>
                  </div>
                )}
              </div>

              <div
                className="gd-markdown-body"
                dangerouslySetInnerHTML={{ __html: renderGestureMarkdown(node.message) }}
              />

              {!isParent && (
                <div className="gd-context-footer">
                  <button
                    type="button"
                    className="gd-context-jump-btn"
                    onClick={() => onJump(node.floorIndex!, origin)}
                    aria-label={`跳至第 ${node.floorIndex} 楼贴文`}
                  >
                    <JumpIcon size={12} />
                    <span>跳至贴文</span>
                  </button>

                  {nestedCount > 0 && (
                    <button
                      type="button"
                      className="gd-context-followup-btn"
                      aria-label={`跳至第 ${node.floorIndex} 楼并查看 ${nestedCount} 条后续 SubGesture`}
                      onClick={() => onJumpAndExpandChildren?.(node.floorIndex!, node.id, origin)}
                    >
                      <span>{nestedCount} 条后续 SubGesture</span>
                      <span aria-hidden="true">→</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          </section>
        );
      })}

      {isParent ? (
        <button
          type="button"
          className="gd-context-parent-collapse"
          onClick={onCollapse}
          aria-label="收起关联楼层"
          title="收起关联楼层"
        >
          <IconCaretDownFilled size={12} />
        </button>
      ) : (
        <>
          {nodes.length > limit && (
            <button
              type="button"
              className="gd-context-more-btn"
              onClick={() => setLimit((prev) => prev + 8)}
            >
              查看更多 SubGesture
            </button>
          )}
          <button
            type="button"
            className="gd-context-collapse"
            onClick={onCollapse}
            aria-label="收起 SubGesture"
            title="收起 SubGesture"
          >
            <IconCaretUpFilled size={12} />
          </button>
        </>
      )}
    </div>
  );
}
