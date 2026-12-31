function resolveHeaderOffset(): number {
  if (
    document.body.classList.contains('read-mode') ||
    document.documentElement.getAttribute('data-readmode') === 'true'
  ) {
    return 24;
  }
  const stored = parseFloat(
    document.documentElement.style.getPropertyValue('--site-header-height') ||
      window.getComputedStyle(document.documentElement).getPropertyValue('--site-header-height') ||
      '0',
  );
  const header = document.getElementById('page-header');
  const headerHeight = stored || header?.getBoundingClientRect().height || 60;
  return Math.round(headerHeight + 14);
}

function syncScrollableOverflow(root: HTMLElement) {
  const surfaces = root.querySelectorAll<HTMLElement>('.toc-content, .aside-list');
  const states = Array.from(surfaces, (surface) => {
    const { scrollHeight, clientHeight, scrollTop } = surface;
    const overflow = scrollHeight - clientHeight > 6;
    return {
      surface,
      top: String(overflow && scrollTop > 4),
      bottom: String(overflow && scrollTop + clientHeight < scrollHeight - 4),
    };
  });
  for (const { surface, top, bottom } of states) {
    if (surface.dataset.overflowTop !== top) surface.dataset.overflowTop = top;
    if (surface.dataset.overflowBottom !== bottom) surface.dataset.overflowBottom = bottom;
  }
}

type RecentHandoffState = 'toc' | 'handoff' | 'support';

// The recent card crosses two independently sticky groups on compact TOCs.
// Keep the handoff state between animation frames so a direction reversal at
// the copyright line cannot make the card snap back to the other group.
let recentHandoffState: RecentHandoffState = 'toc';
let recentHandoffDirection: 'up' | 'down' | 'idle' = 'idle';
let previousPostScrollY: number | null = null;
let recentHandoffPath = '';
let recentHandoffCompact: boolean | null = null;

interface PostStickyGeometry {
  isCompact: boolean;
  docTrackTocTop: number;
  docArticleTop: number;
  docArticleBottom: number;
  docCopyrightTop: number;
  docPostBottom: number;
  gap: number;
  tocHeight: number;
  recentHeight: number;
  supportHeight: number;
}

let cachedPostGeometry: PostStickyGeometry | null = null;

interface TocViewportRect {
  top: number;
  bottom: number;
  height: number;
}

/**
 * Predict the TOC's sticky rectangle for the current scroll sample. Scroll
 * events run before the browser recalculates CSS-sticky positions, so reading
 * getBoundingClientRect() in that callback can return the previous frame. The
 * track and article document coordinates are stable; projecting them against
 * the new scrollY gives the same rectangle the browser will settle on, with no
 * one-frame lag for the recent-card collision lock.
 */
function resolveTocViewportRect({
  topOffset,
  scrollY,
  trackTop,
  articleBottom,
  tocHeight,
}: {
  topOffset: number;
  scrollY: number;
  trackTop: number;
  articleBottom: number;
  tocHeight: number;
}): TocViewportRect | null {
  if (![topOffset, scrollY, trackTop, articleBottom, tocHeight].every(Number.isFinite) || tocHeight <= 0) {
    return null;
  }

  const naturalTop = trackTop - scrollY;
  const trackEndTop = articleBottom - scrollY - tocHeight;
  const top = Math.min(Math.max(naturalTop, topOffset), trackEndTop);
  return { top, bottom: top + tocHeight, height: tocHeight };
}

function resolveRecentHandoff(
  isCompact: boolean,
  topOffset: number,
  scrollY: number,
  copyrightViewportTop: number,
  tocGroupTop: number,
  cardHeight: number,
): { state: RecentHandoffState; direction: 'up' | 'down' | 'idle'; top: number } {
  const path = window.location.pathname;
  if (path !== recentHandoffPath) {
    recentHandoffPath = path;
    recentHandoffState = 'toc';
    recentHandoffDirection = 'idle';
    previousPostScrollY = scrollY;
  }

  if (recentHandoffCompact !== isCompact) {
    recentHandoffCompact = isCompact;
    recentHandoffState = 'toc';
    recentHandoffDirection = 'idle';
    previousPostScrollY = scrollY;
  }

  const delta = previousPostScrollY === null ? 0 : scrollY - previousPostScrollY;
  if (delta > 0.5) recentHandoffDirection = 'down';
  else if (delta < -0.5) recentHandoffDirection = 'up';
  previousPostScrollY = scrollY;

  if (!isCompact || cardHeight <= 0) {
    recentHandoffState = 'toc';
    return { state: recentHandoffState, direction: recentHandoffDirection, top: tocGroupTop };
  }

  const headerTop = topOffset;
  const handoffStart = tocGroupTop + cardHeight;
  const handoffEnd = headerTop + cardHeight;

  // Establish a deterministic state after a restored/anchored page load.
  if (recentHandoffDirection === 'idle') {
    if (copyrightViewportTop <= handoffEnd) recentHandoffState = 'support';
    else if (copyrightViewportTop <= handoffStart) recentHandoffState = 'handoff';
    else recentHandoffState = 'toc';
  } else if (recentHandoffDirection === 'down') {
    if (recentHandoffState === 'toc' && copyrightViewportTop <= handoffStart) {
      recentHandoffState = 'handoff';
    }
    if (recentHandoffState === 'handoff' && copyrightViewportTop <= handoffEnd) {
      recentHandoffState = 'support';
    }
  } else if (recentHandoffDirection === 'up') {
    if (recentHandoffState === 'support' && copyrightViewportTop >= handoffEnd) {
      recentHandoffState = 'handoff';
    }
    if (recentHandoffState === 'handoff' && copyrightViewportTop >= handoffStart) {
      recentHandoffState = 'toc';
    }
  }

  const handoffTop = Math.max(headerTop, Math.min(tocGroupTop, copyrightViewportTop - cardHeight));
  const top = recentHandoffState === 'toc'
    ? tocGroupTop
    : recentHandoffState === 'support'
      ? headerTop
      : handoffTop;

  return { state: recentHandoffState, direction: recentHandoffDirection, top };
}

/**
 * Resolve the compact-mode recent-card top from the TOC's *resolved* lower
 * edge. Before the TOC reaches the sticky offset, keep the card at its natural
 * flow position so a late font/image measurement can never push it downward
 * and make it appear to flash in from below. Once the TOC is sticky, the live
 * lower edge becomes the collision boundary and the fixed layout gap is kept
 * in both scroll directions.
 */
function resolveCompactRecentTop({
  topOffset,
  gap,
  tocBox,
  tocViewport,
}: {
  topOffset: number;
  gap: number;
  tocBox: HTMLElement | null;
  tocViewport?: TocViewportRect | null;
}) {
  if (!tocBox) return topOffset;

  const tocRect = tocViewport ?? tocBox.getBoundingClientRect();
  if (!Number.isFinite(tocRect.top) || !Number.isFinite(tocRect.bottom)) {
    return topOffset;
  }

  // Read the rendered track gap at the point of use. During hydration the
  // cached geometry can briefly contain the pre-font/pre-CSS value (often
  // 32px while the settled layout is 16px), which would place the first
  // recent card too low and look like it flashed in from below.
  const layout = tocBox.closest<HTMLElement>('.sticky_layout');
  const renderedGap = layout
    ? Number.parseFloat(getComputedStyle(layout).rowGap)
    : Number.NaN;
  const pairGap = Number.isFinite(renderedGap) ? Math.max(0, renderedGap) : gap;
  // Before the TOC reaches the sticky offset the two cards are already in the
  // same document flow. Returning a large, document-derived top value here
  // would make CSS sticky push the recent card down for one frame while the
  // profile/font measurements settle (the "flash in from below" artefact).
  // The returned threshold is the natural pair top in that phase, so CSS
  // sticky does not allow the recent card to cross the TOC's lower edge.
  const tocIsSticky = tocRect.top <= topOffset + 0.5;

  // Once the TOC is pinned, its *lower* edge is the collision lock. The bottom
  // edge must be considered as soon as it re-enters the viewport (not only
  // after it crosses the header offset): during an upward scroll the TOC can
  // occupy the 0..topOffset band while the recent card is still at the header,
  // which was the one-frame overlap reported on short posts.
  const tocNearStickyBoundary = tocRect.top >= topOffset - 10;
  const tocCollisionTop = tocIsSticky && tocRect.bottom > 0.5
    ? Math.max(
      tocRect.bottom + pairGap,
      tocNearStickyBoundary ? topOffset + tocRect.height + pairGap : topOffset,
    )
    : topOffset;

  // Keep the sticky threshold at the pair's natural top before the TOC pins.
  // This makes the browser enforce the clearance during the same native
  // scroll sample in which the TOC reaches `topOffset`; waiting for a scroll
  // listener would leave a one-frame overlap at that boundary.
  const naturalPairTop = topOffset + tocRect.height + pairGap;

  return Math.max(topOffset, tocIsSticky ? tocCollisionTop : naturalPairTop);
}

interface HomeStickyGeometry {
  card: HTMLElement;
  enterY: number;
  leaveY: number;
}

// CSS moves the sticky box. Only its state label depends on the scroll sample.
function syncHomeScrollPosition({ card, enterY, leaveY }: HomeStickyGeometry, scrollY: number) {
  const state = scrollY < enterY - 1 ? 'entering' : scrollY >= leaveY - 1 ? 'leaving' : 'reading';
  if (card.dataset.stickyState !== state) card.dataset.stickyState = state;
}

function updateHomeSticky(topOffset: number, isMobile: boolean, scheduleUpdate: () => void): HomeStickyGeometry | null {
  const feed = document.getElementById('recent-posts');
  if (!feed) return null;

  const stickyGroup = document.getElementById('home-posts-sticky-group');
  const card = document.querySelector<HTMLElement>('.card-feature-panel--overview');
  const track = document.getElementById('aside-track-overview');
  const box = document.getElementById('aside-sticky-box-overview') ?? card;
  const pageAside = document.querySelector<HTMLElement>('.page-aside');
  const asideContent = document.getElementById('aside-content');
  const hasVisibleAside = !isMobile && document.documentElement.dataset.aside !== 'collapsed' &&
    !document.body.classList.contains('read-mode') && document.documentElement.dataset.readmode !== 'true' &&
    pageAside && asideContent && pageAside.offsetParent !== null;
  const wasLeft = document.body.dataset.homeSticky === 'left';
  const feedPage = Number.parseInt(feed.dataset.feedPage || '1', 10);
  const feedPages = Number.parseInt(feed.dataset.feedPages || '1', 10);
  const isLastPage = feed.dataset.isLastPage === 'true' || (feedPage >= feedPages && feedPages > 0);
  const boxHeight = hasVisibleAside ? box?.offsetHeight ?? 0 : 0;

  // Compare natural heights: after an in-place page switch the previous feed's
  // stretched track must not make the right column appear taller than it is.
  let leftTop: string | null = null;
  if (hasVisibleAside && isLastPage && stickyGroup && asideContent) {
    const categoryHeight = document.getElementById('categoryBar')?.offsetHeight ?? 0;
    const groupHeight = stickyGroup.offsetHeight;
    const stretch = track && box ? Math.max(0, track.offsetHeight - boxHeight) : 0;
    if (categoryHeight + groupHeight < asideContent.offsetHeight - stretch - 60) {
      const viewportHeight = window.innerHeight;
      const top = groupHeight <= viewportHeight - topOffset
        ? topOffset
        : Math.max(16, viewportHeight - groupHeight - 16);
      leftTop = `${Math.round(top)}px`;
    }
  }

  const rightActive = Boolean(hasVisibleAside && leftTop === null && card);
  let geometry: HomeStickyGeometry | null = null;
  let height = 'auto';
  if (rightActive && !wasLeft && card) {
    const boundary = document.getElementById('home-pagination') ?? feed;
    const scrollY = window.scrollY;
    const boundaryBottom = boundary.getBoundingClientRect().bottom + scrollY;
    const trackTop = (track ?? box ?? card).getBoundingClientRect().top + scrollY;
    // The padded outer box, not the inner card, is the CSS sticky element.
    height = `${Math.max(boxHeight, Math.round(boundaryBottom - trackTop))}px`;
    geometry = { card, enterY: trackTop - topOffset, leaveY: boundaryBottom - boxHeight - topOffset };
    syncScrollableOverflow(card);
    syncHomeScrollPosition(geometry, scrollY);
  }

  // No layout reads after this point. A pinned left group moves its pagination;
  // release it before measuring the new right-hand boundary on the next frame.
  if (leftTop !== null && stickyGroup) {
    if (!wasLeft) document.body.dataset.homeSticky = 'left';
    if (feed.dataset.homeSticky !== 'left') feed.dataset.homeSticky = 'left';
    if (stickyGroup.style.getPropertyValue('--home-left-sticky-top') !== leftTop) {
      stickyGroup.style.setProperty('--home-left-sticky-top', leftTop);
    }
  } else {
    if (wasLeft) document.body.removeAttribute('data-home-sticky');
    if (feed.dataset.homeSticky) feed.removeAttribute('data-home-sticky');
    stickyGroup?.style.removeProperty('--home-left-sticky-top');
    if (wasLeft && rightActive) scheduleUpdate();
  }

  if (track) {
    const minHeight = height === 'auto' ? '0px' : height;
    if (track.style.minHeight !== minHeight) track.style.minHeight = minHeight;
    if (track.style.height !== height) track.style.height = height;
  }
  if (card) {
    if (card.style.transform !== 'none') card.style.transform = 'none';
    if (!rightActive && card.dataset.stickyState !== 'static') card.dataset.stickyState = 'static';
    card.classList.toggle('is-static-layout', !rightActive);
    card.classList.toggle('is-sticky-active', rightActive);
  }
  return geometry;
}

function syncReadingProgress(articleRect: Pick<DOMRect, 'top' | 'height'>, topOffset: number) {
  const total = Math.max(1, articleRect.height - window.innerHeight * 0.7);
  const progress = Math.min(100, Math.max(0, Math.round(((topOffset - articleRect.top) / total) * 100)));
  const label = document.querySelector<HTMLElement>('#card-toc .toc-percentage');
  if (label && label.textContent === `${progress}%`) return;
  if (label) label.textContent = `${progress}%`;
  const bar = document.querySelector<HTMLElement>('#card-toc .toc-progress__bar');
  if (bar) bar.style.transform = `scaleX(${progress / 100})`;
}

function syncPostScrollPosition(topOffset: number) {
  if (!cachedPostGeometry) return;

  const aside = document.getElementById('aside-content');
  const articleContainer = document.getElementById('article-container');
  const isReadMode =
    document.body.classList.contains('read-mode') ||
    document.documentElement.getAttribute('data-readmode') === 'true';

  if (isReadMode) {
    if (articleContainer) syncReadingProgress(articleContainer.getBoundingClientRect(), topOffset);
    return;
  }

  // ResizeObserver maintains the tracks and card dimensions. During a scroll,
  // only the reading position and the compact TOC collision boundary are live.
  const stickyBoxToc = document.getElementById('aside-sticky-box-toc');
  const stickyBoxRecent = document.getElementById('aside-sticky-box-recent');
  const stickyBoxSupport = document.getElementById('aside-sticky-box-support');
  const geometry = cachedPostGeometry;
  if (!aside || !stickyBoxRecent || geometry.recentHeight <= 0) return;

  const docScrollY = window.scrollY;
  // ResizeObserver already owns article geometry. Reading it again after
  // progress-label writes forces an extra page-wide layout on every scroll.
  const articleRect = articleContainer ? {
    top: geometry.docArticleTop - docScrollY,
    height: geometry.docArticleBottom - geometry.docArticleTop,
  } : undefined;

  const copyrightViewportTop = geometry.docCopyrightTop - docScrollY;
  const recentStickyTop = geometry.isCompact
    ? topOffset + geometry.tocHeight + geometry.gap
    : topOffset;
  const handoff = resolveRecentHandoff(
    geometry.isCompact,
    topOffset,
    docScrollY,
    copyrightViewportTop,
    recentStickyTop,
    geometry.recentHeight,
  );

  let recentDesiredTop = geometry.isCompact
    ? handoff.top
    : Math.max(topOffset, Math.min(recentStickyTop, copyrightViewportTop - geometry.recentHeight));

  if (geometry.isCompact) {
    // The TOC is a sticky child, so its live lower edge is the only reliable
    // collision boundary while it is leaving the article track. Using the
    // cached track coordinates here introduced a one-frame lag (the recent
    // card could briefly move up before the TOC had finished moving). Read
    // the resolved card rect from this same scroll sample instead and keep a
    // constant gap until the TOC has fully cleared the sticky offset.
    const projectedToc = resolveTocViewportRect({
      topOffset,
      scrollY: docScrollY,
      trackTop: geometry.docTrackTocTop,
      articleBottom: geometry.docArticleBottom,
      tocHeight: geometry.tocHeight,
    });
    recentDesiredTop = resolveCompactRecentTop({
      topOffset,
      gap: geometry.gap,
      tocBox: stickyBoxToc,
      tocViewport: projectedToc,
    });
  }

  const recentTop = `${Math.round(recentDesiredTop)}px`;
  const supportTop = `${Math.round(recentDesiredTop + geometry.recentHeight + geometry.gap)}px`;
  if (stickyBoxRecent.style.getPropertyValue('--recent-sticky-top') !== recentTop) {
    stickyBoxRecent.style.setProperty('--recent-sticky-top', recentTop);
  }
  if (stickyBoxSupport && stickyBoxSupport.style.getPropertyValue('--support-sticky-top') !== supportTop) {
    stickyBoxSupport.style.setProperty('--support-sticky-top', supportTop);
  }
  if (aside.dataset.recentHandoff !== handoff.state) aside.dataset.recentHandoff = handoff.state;
  if (aside.dataset.recentHandoffDirection !== handoff.direction) aside.dataset.recentHandoffDirection = handoff.direction;
  if (articleRect) syncReadingProgress(articleRect, topOffset);
}

function updatePostSticky(topOffset: number, isMobile: boolean) {
  const aside = document.getElementById('aside-content');
  const post = document.getElementById('post');
  const articleContainer = document.getElementById('article-container');
  const copyrightBlock = document.querySelector<HTMLElement>('.post-copyright-block');
  const pageMain = document.querySelector<HTMLElement>('.page-main');
  const cardToc = document.getElementById('card-toc');

  const trackToc = document.getElementById('aside-track-toc');
  const stickyBoxToc = document.getElementById('aside-sticky-box-toc');
  const trackRecent = document.getElementById('aside-track-recent');
  const stickyBoxRecent = document.getElementById('aside-sticky-box-recent');
  const trackSupport = document.getElementById('aside-track-support');
  const stickyBoxSupport = document.getElementById('aside-sticky-box-support');
  const stickyLayout = document.getElementById('post-sticky-layout');

  if (!aside) return;

  if (isMobile) {
    [trackToc, trackRecent, trackSupport].forEach((track) => {
      if (!track) return;
      track.style.minHeight = '0px';
      track.style.height = 'auto';
      track.style.marginTop = '0px';
      track.style.paddingTop = '0px';
    });
    stickyBoxRecent?.style.removeProperty('--recent-sticky-top');
    stickyBoxSupport?.style.removeProperty('--support-sticky-top');
    recentHandoffState = 'toc';
    recentHandoffDirection = 'idle';
    previousPostScrollY = window.scrollY;
    recentHandoffCompact = null;
    cachedPostGeometry = null;
    return;
  }

  const mainEl = post ?? pageMain;
  if (!mainEl || !trackToc) return;

  const isReadMode =
    document.body.classList.contains('read-mode') ||
    document.documentElement.getAttribute('data-readmode') === 'true';

  if (isReadMode) {
    const docScrollY = window.scrollY;
    const postRect = mainEl.getBoundingClientRect();
    const docPostBottom = postRect.bottom + docScrollY;
    const docTrackTocTop = postRect.top + docScrollY;

    trackToc.style.minHeight = '100%';
    trackToc.style.height = '100%';
    trackToc.style.marginTop = '0px';

    if (stickyLayout) {
      stickyLayout.style.minHeight = '100%';
      stickyLayout.style.height = '100%';
    }

    if (trackRecent) {
      trackRecent.style.display = 'none';
      trackRecent.style.marginTop = '0px';
      trackRecent.style.minHeight = '0px';
      trackRecent.style.height = '0px';
    }
    if (trackSupport) {
      trackSupport.style.display = 'none';
      trackSupport.style.marginTop = '0px';
      trackSupport.style.minHeight = '0px';
      trackSupport.style.height = '0px';
      trackSupport.style.paddingTop = '0px';
    }
    aside.dataset.tocType = 'long';
    cachedPostGeometry = {
      isCompact: false,
      docTrackTocTop,
      docArticleTop: docTrackTocTop,
      docArticleBottom: docPostBottom,
      docCopyrightTop: docPostBottom,
      docPostBottom,
      gap: 20,
      recentHeight: 0,
      supportHeight: 0,
      tocHeight: stickyBoxToc?.offsetHeight ?? 0,
    };
    return;
  }

  if (!trackSupport) return;
  trackRecent?.style.removeProperty('display');
  trackSupport?.style.removeProperty('display');

  // Start every full geometry pass from the natural flow. Keeping the
  // previous scroll-derived `top` while tracks are being remeasured lets a
  // stale value push the recent card below its TOC for one frame (especially
  // while the profile card or web fonts hydrate). The final sticky offsets are
  // written again after the tracks settle below, before the browser paints.
  stickyBoxRecent?.style.removeProperty('--recent-sticky-top');
  stickyBoxSupport?.style.removeProperty('--support-sticky-top');

  // Measure the natural flow first. Previous inline heights/margins can move
  // the flex column while it is being resized (especially when the profile
  // card hydrates); clearing them before the read prevents a one-frame drift.
  [trackToc, trackRecent, trackSupport].forEach((track) => {
    if (!track) return;
    track.style.removeProperty('min-height');
    track.style.removeProperty('height');
    track.style.removeProperty('margin-top');
  });

  // A short TOC is defined by its real rendered footprint, not only heading count.
  // This keeps the behaviour stable when typography or viewport dimensions change.
  let isCompact = false;
  if (cardToc) {
    const viewportColumnHeight = Math.max(320, window.innerHeight - topOffset);
    // Compactness follows the rendered card footprint. Heading count and list
    // scrollHeight can disagree with the actual padded card (especially after
    // fonts settle), which would make the two sticky groups switch modes at
    // different times and cause a visible flash in the recent card.
    const tocCardHeight = cardToc.offsetHeight;
    isCompact = tocCardHeight > 0 && tocCardHeight <= viewportColumnHeight * 0.5;
    aside.dataset.tocType = isCompact ? 'short' : 'long';
  } else {
    aside.dataset.tocType = 'none';
  }

  // Read all geometry before writing styles. The three tracks then move as one
  // mapped system, so the sidebar never lags behind the article column.
  const docScrollY = window.scrollY;
  const articleRect = articleContainer?.getBoundingClientRect();
  const copyrightRect = copyrightBlock?.getBoundingClientRect();
  const postRect = mainEl.getBoundingClientRect();
  const trackTocRect = trackToc.getBoundingClientRect();

  const docArticleBottom = articleRect
    ? articleRect.bottom + docScrollY
    : (copyrightRect ? copyrightRect.top + docScrollY : docScrollY);
  const articleToCopyrightGap = articleRect && copyrightRect
    ? Math.max(0, copyrightRect.top - articleRect.bottom)
    : 0;
  const docCopyrightTop = docArticleBottom + articleToCopyrightGap;
  const docPostBottom = postRect.bottom + docScrollY;

  const gap = Math.max(0, Number.parseFloat(stickyLayout ? getComputedStyle(stickyLayout).rowGap : '20') || 20);
  const asideGap = Math.max(0, Number.parseFloat(getComputedStyle(aside).rowGap) || gap);
  const profileRect = aside.querySelector<HTMLElement>('.profile-card')?.getBoundingClientRect();
  const layoutRect = stickyLayout?.getBoundingClientRect();
  const tocFlowTop = profileRect
    ? profileRect.bottom + asideGap
    : (layoutRect?.top ?? trackTocRect.top);
  const docTrackTocTop = tocFlowTop + docScrollY;
  const tocHeight = stickyBoxToc?.offsetHeight ?? 0;
  const recentHeight = stickyBoxRecent?.offsetHeight ?? 0;
  const supportHeight = stickyBoxSupport?.offsetHeight ?? 0;
  const supportPadding = !isCompact && recentHeight > 0 ? recentHeight + gap : 0;
  // Reserve the support card in the recent track so the two groups never
  // collide while the recent card is handing off. The support track itself
  // still owns the post's exact lower boundary below.
  const recentTrackReserve = supportHeight > 0 ? supportHeight + gap : 0;
  // The sticky offset clears the recent card once it reaches the header. Before
  // that point, keep the same visual separation in normal document flow.
  // This padding is included in the fixed track height below, so it cannot
  // extend the support boundary past #post.
  trackSupport.style.paddingTop = `${Math.round(supportPadding)}px`;

  const recentStickyTop = isCompact ? topOffset + tocHeight + gap : topOffset;
  const copyrightViewportTop = docCopyrightTop - docScrollY;
  const handoff = resolveRecentHandoff(
    isCompact,
    topOffset,
    docScrollY,
    copyrightViewportTop,
    recentStickyTop,
    recentHeight,
  );
  const projectedToc = isCompact
    ? resolveTocViewportRect({
      topOffset,
      scrollY: docScrollY,
      trackTop: docTrackTocTop,
      articleBottom: docArticleBottom,
      tocHeight,
    })
    : null;
  const recentDesiredTop = isCompact
    // Use the resolved TOC lower edge for both the initial pairing and the
    // article-end lock. This keeps the two cards adjacent from the moment
    // they enter the sticky viewport and prevents the recent card from
    // appearing from below while the TOC is still moving.
    ? resolveCompactRecentTop({
      topOffset,
      gap,
      tocBox: stickyBoxToc,
      tocViewport: projectedToc,
    })
    : Math.max(topOffset, Math.min(recentStickyTop, copyrightViewportTop - recentHeight));
  aside.dataset.recentHandoff = handoff.state;
  aside.dataset.recentHandoffDirection = handoff.direction;

  // TOC termination is tied to the article's bottom, not the copyright card.
  // For a sticky child this means its track must end at articleBottom.
  const targetTocHeight = Math.max(0, Math.round(docArticleBottom - docTrackTocTop));
  trackToc.style.minHeight = `${targetTocHeight}px`;
  trackToc.style.height = `${targetTocHeight}px`;

  if (trackRecent && stickyBoxRecent && recentHeight > 0) {
    const docTrackRecentFlowTop = docTrackTocTop + targetTocHeight + gap;
    // Keep one physical recent card for the whole post. Its track starts below
    // a short TOC, then continues through the copyright handoff so CSS sticky
    // can move the same card continuously in both scroll directions.
    const targetRecentTop = isCompact
      ? docTrackTocTop + tocHeight + gap
      : docCopyrightTop;
    const recentMarginTop = Math.round(targetRecentTop - docTrackRecentFlowTop);

    trackRecent.style.marginTop = `${recentMarginTop}px`;
    const targetRecentHeight = Math.max(
      recentHeight,
      Math.round(docPostBottom - targetRecentTop - recentTrackReserve),
    );
    trackRecent.style.minHeight = `${targetRecentHeight}px`;
    trackRecent.style.height = `${targetRecentHeight}px`;
    trackRecent.dataset.stickyMode = isCompact ? 'short-continuous' : 'copyright-continuous';

    stickyBoxRecent.style.setProperty('--recent-sticky-top', `${Math.round(recentDesiredTop)}px`);
  } else if (trackRecent) {
    trackRecent.style.marginTop = '0px';
    trackRecent.style.minHeight = '0px';
    trackRecent.style.height = '0px';
  }

  // TG/category cards keep their copyright baseline. Their sticky top is
  // mapped to the moving recent card's bottom, so TG travels upward with it
  // instead of jumping when the two groups exchange control.
  const recentTrackTop = trackRecent
    ? (isCompact ? docTrackTocTop + tocHeight + gap : docCopyrightTop)
    : docTrackTocTop + targetTocHeight + gap;
  const recentTrackHeight = trackRecent
    ? Math.max(recentHeight, Math.round(docPostBottom - recentTrackTop - recentTrackReserve))
    : 0;
  const supportFlowTop = recentTrackTop + recentTrackHeight + gap;
  trackSupport.style.marginTop = `${Math.round(docCopyrightTop - supportFlowTop)}px`;
  // The support track is never allowed to begin above the copyright baseline.
  // A small flex settling correction prevents TG/category cards from becoming
  // active a frame early while the article/sidebar columns are hydrating.
  const supportTrackDocTop = trackSupport.getBoundingClientRect().top + docScrollY;
  if (supportTrackDocTop < docCopyrightTop - 0.5) {
    const currentMargin = Number.parseFloat(trackSupport.style.marginTop) || 0;
    trackSupport.style.marginTop = `${Math.round(currentMargin + docCopyrightTop - supportTrackDocTop)}px`;
  }
  stickyBoxSupport?.style.setProperty('--support-sticky-top', `${Math.round(recentDesiredTop + recentHeight + gap)}px`);
  // Extend the support track so its bottom edge resolves against the post
  // shell's bottom, preserving synchronized end-of-column behaviour.
  const targetSupportHeight = Math.max(
    supportHeight + supportPadding,
    Math.round(docPostBottom - docCopyrightTop),
  );
  trackSupport.style.minHeight = `${targetSupportHeight}px`;
  trackSupport.style.height = `${targetSupportHeight}px`;

  // Flex gaps and hydrated card dimensions can move the support track after
  // its first margin calculation. Reconcile the final document coordinate so
  // its top is exactly the copyright baseline and its fixed height terminates
  // at the same #post bottom as the main column.
  const settledSupportTop = trackSupport.getBoundingClientRect().top + docScrollY;
  const supportTopCorrection = docCopyrightTop - settledSupportTop;
  if (Math.abs(supportTopCorrection) > 0.5) {
    const currentMargin = Number.parseFloat(trackSupport.style.marginTop) || 0;
    trackSupport.style.marginTop = `${Math.round(currentMargin + supportTopCorrection)}px`;
  }

  // Re-read the track origin after all inline heights/margins have been
  // applied. Profile/media hydration can change the sidebar flow by a few
  // pixels during this pass; caching the pre-write coordinate would make the
  // first recent-card top start below its natural position until the next
  // scroll event.
  const resolvedTrackTocTop = trackToc.getBoundingClientRect().top + docScrollY;
  if (isCompact && stickyBoxRecent) {
    const settledToc = resolveTocViewportRect({
      topOffset,
      scrollY: docScrollY,
      trackTop: resolvedTrackTocTop,
      articleBottom: docArticleBottom,
      tocHeight,
    });
    const settledRecentTop = resolveCompactRecentTop({
      topOffset,
      gap,
      tocBox: stickyBoxToc,
      tocViewport: settledToc,
    });
    stickyBoxRecent.style.setProperty('--recent-sticky-top', `${Math.round(settledRecentTop)}px`);
    stickyBoxSupport?.style.setProperty(
      '--support-sticky-top',
      `${Math.round(settledRecentTop + recentHeight + gap)}px`,
    );
  }

  cachedPostGeometry = {
    isCompact,
    docTrackTocTop: resolvedTrackTocTop,
    docArticleTop: articleRect ? articleRect.top + docScrollY : docTrackTocTop,
    docArticleBottom,
    docCopyrightTop,
    docPostBottom,
    gap,
    tocHeight,
    recentHeight,
    supportHeight,
  };

  const reconcileSupportBoundary = () => {
    if (!trackSupport.isConnected) return;
    const liveCopyright = copyrightBlock?.getBoundingClientRect();
    const livePost = mainEl.getBoundingClientRect();
    const liveSupport = trackSupport.getBoundingClientRect();
    if (!liveCopyright || !Number.isFinite(liveSupport.top)) return;

    const liveCopyrightTop = liveCopyright.top + window.scrollY;
    const livePostBottom = livePost.bottom + window.scrollY;
    const liveSupportTop = liveSupport.top + window.scrollY;
    const topCorrection = liveCopyrightTop - liveSupportTop;
    if (Math.abs(topCorrection) > 0.5) {
      const currentMargin = Number.parseFloat(trackSupport.style.marginTop) || 0;
      trackSupport.style.marginTop = `${Math.round(currentMargin + topCorrection)}px`;
    }

    const settledHeight = Math.max(
      supportHeight + supportPadding,
      Math.round(livePostBottom - liveCopyrightTop),
    );
    if (Math.abs(trackSupport.getBoundingClientRect().height - settledHeight) > 0.5) {
      trackSupport.style.minHeight = `${settledHeight}px`;
      trackSupport.style.height = `${settledHeight}px`;
    }
  };

  // A late island/font pass can settle the flex column after this function
  // returns. Run the same boundary check after layout has been committed so
  // short and long TOCs share one exact support termination line.
  window.requestAnimationFrame(() => {
    reconcileSupportBoundary();
    window.requestAnimationFrame(reconcileSupportBoundary);
  });

  aside.dataset.tocTermination = 'article-bottom';
  aside.dataset.supportActivation = 'copyright';

  if (articleRect) syncReadingProgress(articleRect, topOffset);
}

export function initStickySidebar() {
  const mobile = window.matchMedia('(max-width: 1199px)');
  let homeGeometry: HomeStickyGeometry | null = null;
  let frame = 0;
  let scrollIdleTimer = 0;
  let scrollSyncActive = false;
  let geometryDirty = false;
  let cachedHeaderOffset = 74;

  const update = () => {
    const pageType = document.body.dataset.type;
    if (pageType !== 'post') cachedPostGeometry = null;
    const isMobile = mobile.matches;
    const topOffset = isMobile && pageType === 'post' ? cachedHeaderOffset : resolveHeaderOffset();
    cachedHeaderOffset = topOffset;
    homeGeometry = pageType === 'home' ? updateHomeSticky(topOffset, isMobile, scheduleUpdate) : null;

    const rootStyle = document.documentElement.style;
    if (!(isMobile && pageType === 'post') && rootStyle.getPropertyValue('--sticky-column-top') !== `${topOffset}px`) {
      rootStyle.setProperty('--sticky-column-top', `${topOffset}px`);
    }
    if (pageType === 'post') updatePostSticky(topOffset, isMobile);
  };

  const scheduleUpdate = () => {
    // Only invalidate measurements when the layout actually changes, not on
    // every pause between wheel events. Defer track writes until scrolling ends.
    if (scrollSyncActive) {
      geometryDirty = true;
      return;
    }
    if (frame) return;
    frame = window.requestAnimationFrame(() => {
      frame = 0;
      update();
    });
  };

  // Native scrolling moves the article and CSS-sticky TOC before the next
  // paint. The compact-post recent card also has a scroll-derived top value;
  // waiting for rAF leaves one visible frame where the main column has moved
  // but that card still uses its previous position. Update post geometry in
  // the scroll event itself so both columns consume the same scroll sample.
  const handleScroll = () => {
    const pageType = document.body.dataset.type;
    if (pageType === 'home') {
      if (homeGeometry) syncHomeScrollPosition(homeGeometry, window.scrollY);
      return;
    }
    if (pageType !== 'post' || mobile.matches) return;

    scrollSyncActive = true;
    window.clearTimeout(scrollIdleTimer);
    scrollIdleTimer = window.setTimeout(() => {
      scrollSyncActive = false;
      if (geometryDirty) scheduleUpdate();
      geometryDirty = false;
    }, 120);
    if (frame) {
      window.cancelAnimationFrame(frame);
      frame = 0;
      geometryDirty = true;
    }
    if (cachedPostGeometry) syncPostScrollPosition(cachedHeaderOffset);
    else update();
  };

  const resizeObserver = new ResizeObserver(scheduleUpdate);
  let pageListeners: AbortController | undefined;
  let settleTimer = 0;
  const releasePage = () => {
    resizeObserver.disconnect();
    pageListeners?.abort();
    window.clearTimeout(scrollIdleTimer);
    window.clearTimeout(settleTimer);
    if (frame) window.cancelAnimationFrame(frame);
    frame = 0;
    scrollSyncActive = false;
    geometryDirty = false;
    cachedPostGeometry = null;
    recentHandoffCompact = null; // Reinitialize the handoff even when returning to the same post URL.
    homeGeometry = null;
  };

  const observePage = () => {
    releasePage();
    const pageType = document.body.dataset.type;
    const observe = (selector: string) => {
      document.querySelectorAll(selector).forEach((el) => resizeObserver.observe(el, { box: 'border-box' }));
    };
    observe('#page-header');
    if (pageType === 'home') {
      // Watch the inputs, not the track height that we write. The hero and
      // preceding aside cards can move the track without changing its size.
      observe('.page-shell__hero, .page-main, #recent-posts, #categoryBar, #home-posts-sticky-group, #home-pagination');
      observe('#aside-content, #aside-content > :not(#home-sticky-layout), #aside-sticky-box-overview, .card-feature-panel--overview');
      pageListeners = new AbortController();
      const { signal } = pageListeners;
      const card = document.querySelector<HTMLElement>('.card-feature-panel--overview');
      if (card) {
        card.addEventListener('scroll', () => syncScrollableOverflow(card), { capture: true, passive: true, signal });
      }
      // Transforms affect document coordinates but do not notify ResizeObserver.
      const onMotionEnd = (event: Event) => {
        if (event.target === event.currentTarget) scheduleUpdate();
      };
      document.getElementById('content-inner')?.addEventListener('animationend', onMotionEnd, { signal });
      document.getElementById('home-posts-sticky-group')?.addEventListener('transitionend', onMotionEnd, { signal });
    } else if (pageType === 'post') {
      observe('.page-shell__hero, #article-container, #post, .post-copyright-block, .page-main, #aside-content, #sidebar-profile-card');
      observe('#aside-sticky-box-toc, #aside-sticky-box-recent, #aside-sticky-box-support');
      // Reconcile late post islands and media once the initial layout settles.
      settleTimer = window.setTimeout(scheduleUpdate, 320);
    }
    scheduleUpdate();
  };

  const onModeChange = () => {
    cachedPostGeometry = null;
    homeGeometry = null;
    scheduleUpdate();
  };
  window.addEventListener('load', scheduleUpdate);
  window.addEventListener('scroll', handleScroll, { passive: true });
  window.addEventListener('resize', scheduleUpdate);
  window.addEventListener('pageshow', scheduleUpdate);
  window.addEventListener('shijianus:readmode-changed', onModeChange);
  window.addEventListener('shijianus:asidechange', onModeChange);
  // HomePagination replaces #home-pagination in place, including on history navigation.
  window.addEventListener('shijianus:home-feed-updated', observePage);
  document.addEventListener('astro:before-swap', releasePage);
  document.addEventListener('astro:page-load', observePage);
  observePage();
}

if (typeof window !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initStickySidebar);
  } else {
    initStickySidebar();
  }
}
