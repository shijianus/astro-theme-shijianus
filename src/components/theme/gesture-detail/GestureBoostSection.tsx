import { useState } from 'react';
import { normalizeBoostDisplay } from '../../../lib/gesture-text';
import type { GestureBoost } from '../../../lib/gesture-detail-client';
import { GestureAvatar } from './GestureAvatar';

export function GestureBoostSection({ boosts }: { boosts: GestureBoost[] }) {
  const [expanded, setExpanded] = useState(false);
  if (!boosts.length) return null;

  return (
    <div className="gd-zone3-boost" aria-label="Boost 短评列表">
      {(expanded ? boosts : boosts.slice(-3)).map((b) => {
        const displayText = normalizeBoostDisplay(b.content, b.id);
        return (
          <span key={b.id} className="gd-boost-pill" title={`${b.authorName}: ${displayText}`}>
            <GestureAvatar name={b.authorName} avatar={b.authorAvatar} size={20} />
            <span className="gd-boost-pill__content">{displayText}</span>
          </span>
        );
      })}

      {boosts.length > 3 && (
        <button type="button" className="gd-boost-more" aria-expanded={expanded}
          onClick={() => setExpanded((value) => !value)}>
          {expanded ? '收起 Boost' : `还有 ${boosts.length - 3} 条 Boost`}
        </button>
      )}
    </div>
  );
}
