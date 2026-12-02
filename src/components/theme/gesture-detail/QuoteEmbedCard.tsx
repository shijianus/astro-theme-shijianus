import React, { useState } from 'react';
import type { GestureNode, GestureQuote } from '../../../lib/gesture-detail-client';
import { renderGestureMarkdown } from '../../../lib/gesture-markdown';
import { GestureAvatar } from './GestureAvatar';
import { IconArrowUpBold, IconCaretDownFilled, IconCaretUpFilled } from './GestureIcons';

interface QuoteEmbedCardProps {
  quote: GestureQuote;
  quotedNode?: GestureNode | null;
  currentFloorIndex: number;
  onJumpToFloor: (targetFloorIndex: number, originFloorIndex: number) => void;
}

function cleanQuoteExcerpt(text?: string): string {
  return (text || '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '[图片]')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/[*`_>]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Orthogonal Content-Level Quote Block inside the body column.
 * - Left header: (20px avatar) Quoted Author:
 * - Right header: [▾]/[▴] expand full original post content & images, [↑] jump to quoted floor
 */
export function QuoteEmbedCard({
  quote,
  quotedNode,
  currentFloorIndex,
  onJumpToFloor,
}: QuoteEmbedCardProps) {
  const [expanded, setExpanded] = useState(false);

  const authorName = quotedNode?.authorName || quote.authorName;
  const authorAvatar = quotedNode?.authorAvatar || quote.authorAvatar;
  const targetFloor = quotedNode?.floorIndex;
  const fullContent = quotedNode?.message || quote.fullMessage || quote.excerpt;
  const excerptText = cleanQuoteExcerpt(quote.excerpt || quotedNode?.message.slice(0, 120));

  return (
    <div className={`gd-quote-card ${expanded ? 'is-expanded' : ''}`}>
      <div className="gd-quote-card__head">
        <div className="gd-quote-card__author">
          <GestureAvatar
            name={authorName}
            avatar={authorAvatar}
            size={20}
            isOwner={quotedNode?.authorRole === 'admin'}
          />
          <span className="gd-quote-card__name">{authorName}:</span>
        </div>

        <div className="gd-quote-card__actions">
          <button
            type="button"
            className="gd-quote-action-btn"
            aria-expanded={expanded}
            onClick={() => setExpanded((prev) => !prev)}
            title={expanded ? '收起引用全文' : '展开被引用原贴全文'}
            aria-label={expanded ? '收起引用全文' : '展开被引用原贴全文'}
          >
            {expanded ? <IconCaretUpFilled size={12} /> : <IconCaretDownFilled size={12} />}
          </button>

          {targetFloor && (
            <button
              type="button"
              className="gd-quote-action-btn"
              onClick={() => onJumpToFloor(targetFloor, currentFloorIndex)}
              title="跳至被引用楼层"
              aria-label="跳至被引用楼层"
            >
              <IconArrowUpBold size={12} />
            </button>
          )}
        </div>
      </div>

      <div className="gd-quote-card__body">
        {expanded ? (
          <div
            className="gd-markdown-body gd-quote-full-md"
            dangerouslySetInnerHTML={{ __html: renderGestureMarkdown(fullContent) }}
          />
        ) : (
          <p className="gd-quote-excerpt">{excerptText}</p>
        )}
      </div>
    </div>
  );
}
