import { useState } from 'react';
import { Rocket } from 'lucide-react';
import { normalizeBoostDisplay } from '../../../lib/gesture-text';
import type { GestureBoost, GestureNode } from '../../../lib/gesture-detail-client';
import { GestureAvatar } from './GestureAvatar';
import { GestureReplyContext } from './GestureReplyContext';

interface Props {
  boosts: GestureBoost[];
  childrenMap: Map<string, GestureNode[]>;
  floorIndex: number;
  onReply: (boost: GestureBoost) => void;
  onJump: (target: number, origin: number) => void;
  onJumpAndExpandChildren?: (floor: number, id: string, origin: number) => void;
}

export function GestureBoostSection({
  boosts, childrenMap, floorIndex, onReply, onJump, onJumpAndExpandChildren,
}: Props) {
  const [expanded, setExpanded] = useState(false);
  const [selected, setSelected] = useState('');
  if (!boosts.length) return null;
  const visible = expanded ? boosts : boosts.slice(-3);
  const replies = visible.some((b) => b.id === selected) && childrenMap.get(selected);

  return (
    <div className="gd-zone3-boost" role="group" aria-label="此 Gesture 的 Boost">
      {visible.map((boost) => {
        const text = normalizeBoostDisplay(boost.content, boost.id);
        const count = childrenMap.get(boost.id)?.length || 0;
        const label = `${boost.authorName} 的 Boost`;
        const content = <>
          <GestureAvatar name={boost.authorName} avatar={boost.authorAvatar} size={20} />
          <span className="gd-boost-pill__content">{text}</span>
        </>;
        return (
          <div key={boost.id} className="gd-boost-entry" data-boost-id={boost.id}>
            {boost.isOwn ? (
              <span className="gd-boost-pill" title={`${boost.authorName}：${text}`}>{content}</span>
            ) : (
              <button type="button" className="gd-icon-btn gd-boost-trigger"
                aria-label={`回复 ${label}：${text}`} title={`回复 ${label}`} onClick={() => onReply(boost)}>
                {content}<Rocket size={14} fill="currentColor" aria-hidden="true" />
              </button>
            )}
            {count > 0 && (
              <button type="button" className="gd-boost-reply-count" aria-expanded={selected === boost.id}
                aria-label={`查看 ${label} 下的 ${count} 条回复`}
                onClick={() => setSelected(selected === boost.id ? '' : boost.id)}>{count} 条回复</button>
            )}
          </div>
        );
      })}
      {boosts.length > 3 && (
        <button type="button" className="gd-boost-more" aria-expanded={expanded}
          onClick={() => { setExpanded(!expanded); setSelected(''); }}>
          {expanded ? '收起 Boost' : `还有 ${boosts.length - 3} 条 Boost`}
        </button>
      )}
      {replies && replies.length > 0 && (
        <GestureReplyContext key={selected} nodes={replies} childrenMap={childrenMap} origin={floorIndex}
          onJump={onJump} onJumpAndExpandChildren={onJumpAndExpandChildren} onCollapse={() => setSelected('')} />
      )}
    </div>
  );
}
