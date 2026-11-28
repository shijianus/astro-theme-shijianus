import React from 'react';

export interface GestureIconProps {
  size?: number;
  className?: string;
  'aria-label'?: string;
}

function svgBase(size: number, className?: string, ariaLabel?: string) {
  return {
    width: size,
    height: size,
    className,
    focusable: 'false' as const,
    ...(ariaLabel
      ? { role: 'img' as const, 'aria-label': ariaLabel }
      : { 'aria-hidden': true as const }),
    style: { flexShrink: 0, display: 'inline-block', verticalAlign: 'middle' },
  };
}

/** Discourse-style solid curved reply arrow (↩ 回复) */
export function IconReplyFilled({ size = 15, className, 'aria-label': ariaLabel }: GestureIconProps) {
  return (
    <svg viewBox="0 0 20 20" fill="currentColor" {...svgBase(size, className, ariaLabel)}>
      <path d="M8.4 3.45a.85.85 0 0 1 1.45.6v2.7c4.65.18 7.65 2.86 8.12 7.52a.75.75 0 0 1-1.35.51c-1.56-1.95-3.68-2.96-6.77-3.03v2.75a.85.85 0 0 1-1.45.6L2.48 9.72a.95.95 0 0 1 0-1.4L8.4 3.45Z" />
    </svg>
  );
}

/** Discourse-style solid curved forward/reply-target arrow (↪ parent indicator) */
export function IconShareForwardFilled({ size = 13, className, 'aria-label': ariaLabel }: GestureIconProps) {
  return (
    <svg viewBox="0 0 20 20" fill="currentColor" {...svgBase(size, className, ariaLabel)}>
      <path d="M11.6 3.45a.85.85 0 0 0-1.45.6v2.7C5.5 6.93 2.5 9.61 2.03 14.27a.75.75 0 0 0 1.35.51c1.56-1.95 3.68-2.96 6.77-3.03v2.75a.85.85 0 0 0 1.45.6l5.92-5.38a.95.95 0 0 0 0-1.4L11.6 3.45Z" />
    </svg>
  );
}

/** Discourse-style solid stacked layers icon (📚 熱門回覆) */
export function IconLayersFilled({ size = 14, className, 'aria-label': ariaLabel }: GestureIconProps) {
  return (
    <svg viewBox="0 0 20 20" fill="currentColor" {...svgBase(size, className, ariaLabel)}>
      <path d="M9.42 2.26a1.3 1.3 0 0 1 1.16 0l6.65 3.32a.75.75 0 0 1 0 1.34l-6.65 3.32a1.3 1.3 0 0 1-1.16 0L2.77 6.92a.75.75 0 0 1 0-1.34l6.65-3.32Z" />
      <path d="M3.13 9.76a.75.75 0 0 1 1.01-.33L10 12.36l5.86-2.93a.75.75 0 1 1 .67 1.34l-6.2 3.1a.75.75 0 0 1-.66 0l-6.2-3.1a.75.75 0 0 1-.34-1.01Z" />
      <path d="M3.13 13.46a.75.75 0 0 1 1.01-.33L10 16.06l5.86-2.93a.75.75 0 1 1 .67 1.34l-6.2 3.1a.75.75 0 0 1-.66 0l-6.2-3.1a.75.75 0 0 1-.34-1.01Z" />
    </svg>
  );
}

/** Solid community notification bell (🔔) */
export function IconBellFilled({ size = 15, className, 'aria-label': ariaLabel }: GestureIconProps) {
  return (
    <svg viewBox="0 0 20 20" fill="currentColor" {...svgBase(size, className, ariaLabel)}>
      <path d="M10 2a1.25 1.25 0 0 1 1.22.98 5.5 5.5 0 0 1 4.28 5.37v2.42c0 .77.3 1.51.84 2.06l.68.68a.75.75 0 0 1-.53 1.28H3.51a.75.75 0 0 1-.53-1.28l.68-.68a2.9 2.9 0 0 0 .84-2.06V8.35A5.5 5.5 0 0 1 8.78 2.98 1.25 1.25 0 0 1 10 2Zm-2.1 14h4.2a2.15 2.15 0 0 1-4.2 0Z" />
    </svg>
  );
}

/** Solid 4-point summary star + accent sparkle (✦ 總結) */
export function IconSparklesFilled({ size = 14, className, 'aria-label': ariaLabel }: GestureIconProps) {
  return (
    <svg viewBox="0 0 20 20" fill="currentColor" {...svgBase(size, className, ariaLabel)}>
      <path d="M11.2 2.4a.65.65 0 0 1 1.22 0l1.36 3.68 3.68 1.36a.65.65 0 0 1 0 1.22l-3.68 1.36-1.36 3.68a.65.65 0 0 1-1.22 0L9.84 10.02 6.16 8.66a.65.65 0 0 1 0-1.22l3.68-1.36 1.36-3.68Z" />
      <path d="M4.65 11.4a.5.5 0 0 1 .94 0l.68 1.83 1.83.68a.5.5 0 0 1 0 .94l-1.83.68-.68 1.83a.5.5 0 0 1-.94 0l-.68-1.83-1.83-.68a.5.5 0 0 1 0-.94l1.83-.68.68-1.83Z" />
    </svg>
  );
}

/** Bold arrow-up-to-line icon (⤒ 回到主贴顶部 / 首楼) */
export function IconArrowUpToLine({ size = 15, className, 'aria-label': ariaLabel }: GestureIconProps) {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.3"
      strokeLinecap="round"
      strokeLinejoin="round"
      {...svgBase(size, className, ariaLabel)}
    >
      <path d="M4.25 3.25H15.75" />
      <path d="M5.5 11.25 10 6.75l4.5 4.5" />
      <path d="M10 7.25v9.5" />
    </svg>
  );
}

/** Solid open book icon (📖 从主贴开始阅读) */
export function IconBookOpenFilled({ size = 15, className, 'aria-label': ariaLabel }: GestureIconProps) {
  return (
    <svg viewBox="0 0 20 20" fill="currentColor" {...svgBase(size, className, ariaLabel)}>
      <path d="M2.25 4.6A1.35 1.35 0 0 1 3.6 3.25h2.15c1.52 0 2.86.58 3.65 1.48v11.62c-.76-.75-1.98-1.25-3.55-1.25H3.5a1.25 1.25 0 0 1-1.25-1.25V4.6Zm15.5 0A1.35 1.35 0 0 0 16.4 3.25h-2.15c-1.52 0-2.86.58-3.65 1.48v11.62c.76-.75 1.98-1.25 3.55-1.25h2.35a1.25 1.25 0 0 0 1.25-1.25V4.6Z" />
    </svg>
  );
}

/** Solid edit pencil icon (✎) */
export function IconPencilFilled({ size = 14, className, 'aria-label': ariaLabel }: GestureIconProps) {
  return (
    <svg viewBox="0 0 20 20" fill="currentColor" {...svgBase(size, className, ariaLabel)}>
      <path d="M13.88 2.88a2.12 2.12 0 0 1 3 3l-1.06 1.06-3-3 1.06-1.06Zm-2.12 2.12-8.2 8.2a1.5 1.5 0 0 0-.39.67l-.79 3.16a.65.65 0 0 0 .79.79l3.16-.79c.25-.06.49-.2.67-.39l8.2-8.2-3.44-3.44Z" />
    </svg>
  );
}

/** Solid lightning bolt icon (⚡ Boost) */
export function IconBoltFilled({ size = 15, className, 'aria-label': ariaLabel }: GestureIconProps) {
  return (
    <svg viewBox="0 0 20 20" fill="currentColor" {...svgBase(size, className, ariaLabel)}>
      <path d="M11.35 1.85a.7.7 0 0 1 1.22.58l-.92 5.32h4.1a.75.75 0 0 1 .6 1.2l-7.7 9.2a.7.7 0 0 1-1.22-.58l.92-5.32h-4.1a.75.75 0 0 1-.6-1.2l7.7-9.2Z" />
    </svg>
  );
}

/** Sturdy community heart: thick rounded contour at rest, 100% solid filled when reacted */
export function IconHeart({
  size = 16,
  filled = false,
  className,
  'aria-label': ariaLabel,
}: GestureIconProps & { filled?: boolean }) {
  if (filled) {
    return (
      <svg viewBox="0 0 20 20" fill="currentColor" {...svgBase(size, className, ariaLabel)}>
        <path d="M9.65 16.92c-.28-.2-6.9-4.63-6.9-9.12a4.35 4.35 0 0 1 7.25-3.23A4.35 4.35 0 0 1 17.25 7.8c0 4.49-6.62 8.92-6.9 9.12a.62.62 0 0 1-.7 0Z" />
      </svg>
    );
  }
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.15"
      strokeLinecap="round"
      strokeLinejoin="round"
      {...svgBase(size, className, ariaLabel)}
    >
      <path d="M10 16.35s-6.5-4.15-6.5-8.55a3.85 3.85 0 0 1 6.5-2.8 3.85 3.85 0 0 1 6.5 2.8c0 4.4-6.5 8.55-6.5 8.55Z" />
    </svg>
  );
}

/** Solid rounded downward triangle caret (▾ 展开) */
export function IconCaretDownFilled({ size = 12, className, 'aria-label': ariaLabel }: GestureIconProps) {
  return (
    <svg viewBox="0 0 16 16" fill="currentColor" {...svgBase(size, className, ariaLabel)}>
      <path d="M3.45 5.65a.75.75 0 0 1 .65-.4h7.8a.75.75 0 0 1 .58 1.23l-3.9 4.7a.78.78 0 0 1-1.16 0l-3.9-4.7a.75.75 0 0 1-.07-.83Z" />
    </svg>
  );
}

/** Solid rounded upward triangle caret (▴ 收起) */
export function IconCaretUpFilled({ size = 12, className, 'aria-label': ariaLabel }: GestureIconProps) {
  return (
    <svg viewBox="0 0 16 16" fill="currentColor" {...svgBase(size, className, ariaLabel)}>
      <path d="M12.55 10.35a.75.75 0 0 1-.65.4H4.1a.75.75 0 0 1-.58-1.23l3.9-4.7a.78.78 0 0 1 1.16 0l3.9 4.7c.18.22.21.55.07.83Z" />
    </svg>
  );
}

/** Bold rounded chain link icon (🔗) */
export function IconLinkBold({ size = 15, className, 'aria-label': ariaLabel }: GestureIconProps) {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      {...svgBase(size, className, ariaLabel)}
    >
      <path d="M8.3 11.7a3.6 3.6 0 0 0 5.1 0l2.3-2.3a3.6 3.6 0 0 0-5.1-5.1L9.3 5.6" />
      <path d="M11.7 8.3a3.6 3.6 0 0 0-5.1 0l-2.3 2.3a3.6 3.6 0 0 0 5.1 5.1l1.3-1.3" />
    </svg>
  );
}

/** Bold checkmark icon (✓) */
export function IconCheckBold({ size = 15, className, 'aria-label': ariaLabel }: GestureIconProps) {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      {...svgBase(size, className, ariaLabel)}
    >
      <path d="M4 10.5 8.2 14.7 16 6.2" />
    </svg>
  );
}

/** Three solid dots (•••) */
export function IconMoreDotsFilled({ size = 16, className, 'aria-label': ariaLabel }: GestureIconProps) {
  return (
    <svg viewBox="0 0 20 20" fill="currentColor" {...svgBase(size, className, ariaLabel)}>
      <circle cx="4.5" cy="10" r="1.75" />
      <circle cx="10" cy="10" r="1.75" />
      <circle cx="15.5" cy="10" r="1.75" />
    </svg>
  );
}

/** Solid community flag (🚩) */
export function IconFlagFilled({ size = 14, className, 'aria-label': ariaLabel }: GestureIconProps) {
  return (
    <svg viewBox="0 0 20 20" fill="currentColor" {...svgBase(size, className, ariaLabel)}>
      <path d="M4.25 2.5a.85.85 0 0 1 .85.85v.4h9.55a.75.75 0 0 1 .62 1.17L13.4 7.75l1.87 2.83a.75.75 0 0 1-.62 1.17H5.1v5.4a.85.85 0 0 1-1.7 0V3.35a.85.85 0 0 1 .85-.85Z" />
    </svg>
  );
}

/** Solid bookmark (🔖) */
export function IconBookmarkFilled({ size = 14, className, 'aria-label': ariaLabel }: GestureIconProps) {
  return (
    <svg viewBox="0 0 20 20" fill="currentColor" {...svgBase(size, className, ariaLabel)}>
      <path d="M5.2 2.75h9.6c.8 0 1.45.65 1.45 1.45v12.85a.7.7 0 0 1-1.12.56L10 13.85l-5.13 3.76a.7.7 0 0 1-1.12-.56V4.2c0-.8.65-1.45 1.45-1.45Z" />
    </svg>
  );
}

/** Solid trash bin (🗑️) */
export function IconTrashFilled({ size = 14, className, 'aria-label': ariaLabel }: GestureIconProps) {
  return (
    <svg viewBox="0 0 20 20" fill="currentColor" {...svgBase(size, className, ariaLabel)}>
      <path d="M7.5 2.5a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v1h3.75a.75.75 0 0 1 0 1.5h-.82l-.72 11.15A1.75 1.75 0 0 1 12.96 17.8H7.04a1.75 1.75 0 0 1-1.75-1.65L4.57 5h-.82a.75.75 0 0 1 0-1.5H7.5v-1Zm1.1 5.25a.65.65 0 0 0-1.3 0v6a.65.65 0 0 0 1.3 0v-6Zm4.1 0a.65.65 0 0 0-1.3 0v6a.65.65 0 0 0 1.3 0v-6Z" />
    </svg>
  );
}

/** Solid paper plane (➤ 发表) */
export function IconSendFilled({ size = 14, className, 'aria-label': ariaLabel }: GestureIconProps) {
  return (
    <svg viewBox="0 0 20 20" fill="currentColor" {...svgBase(size, className, ariaLabel)}>
      <path d="M2.42 3.08a.8.8 0 0 1 1.06-.75l14.2 6.82a.85.85 0 0 1 0 1.54l-14.2 6.82a.8.8 0 0 1-1.11-.95l1.68-5.31 6.7-.97a.3.3 0 0 0 0-.58l-6.7-.97-1.63-5.65Z" />
    </svg>
  );
}

/** Solid speech bubble (💬 参与讨论回复) */
export function IconCommentFilled({ size = 15, className, 'aria-label': ariaLabel }: GestureIconProps) {
  return (
    <svg viewBox="0 0 20 20" fill="currentColor" {...svgBase(size, className, ariaLabel)}>
      <path d="M3.5 3.25h13A1.75 1.75 0 0 1 18.25 5v8.25A1.75 1.75 0 0 1 16.5 15H8.3l-3.75 2.72a.65.65 0 0 1-1.03-.53V15H3.5a1.75 1.75 0 0 1-1.75-1.75V5c0-.97.78-1.75 1.75-1.75Z" />
    </svg>
  );
}

/** Bold directional arrows & close icon */
export function IconArrowLeftBold({ size = 15, className, 'aria-label': ariaLabel }: GestureIconProps) {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.35"
      strokeLinecap="round"
      strokeLinejoin="round"
      {...svgBase(size, className, ariaLabel)}
    >
      <path d="M16.5 10H2.25" />
      <path d="M7.75 4.5 2.25 10l5.5 5.5" />
    </svg>
  );
}

export function IconArrowUpBold({ size = 12, className, 'aria-label': ariaLabel }: GestureIconProps) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.25"
      strokeLinecap="round"
      strokeLinejoin="round"
      {...svgBase(size, className, ariaLabel)}
    >
      <path d="M8 13V3.25" />
      <path d="M4 7.25 8 3.25l4 4" />
    </svg>
  );
}

export function IconArrowDownBold({ size = 12, className, 'aria-label': ariaLabel }: GestureIconProps) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.25"
      strokeLinecap="round"
      strokeLinejoin="round"
      {...svgBase(size, className, ariaLabel)}
    >
      <path d="M8 3v9.75" />
      <path d="M4 8.75 8 12.75l4-4" />
    </svg>
  );
}

export function IconCloseBold({ size = 12, className, 'aria-label': ariaLabel }: GestureIconProps) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.35"
      strokeLinecap="round"
      {...svgBase(size, className, ariaLabel)}
    >
      <path d="M4 4l8 8M12 4l-8 8" />
    </svg>
  );
}
