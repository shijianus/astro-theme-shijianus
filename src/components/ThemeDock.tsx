import React, { useEffect, useRef, useState } from 'react';
import {
  applyThemeWithBackground,
  markBackgroundAsManual,
  readStorage,
  syncAside,
  visibleBackground,
  type ThemeMode,
} from '../lib/client-theme';
import { 
  toggleLocaleVariant, 
  readStoredLocaleVariant,
  normaliseLocaleVariant,
  getLocaleBadge,
  LOCALE_METADATA,
  convertText,
  type LocaleVariant 
} from '../lib/client-locale';
import { ensureUserPersona } from '../lib/user-persona';

type BackgroundMode = {
  id: string;
  label: string;
};

type ThemeDockProps = {
  defaultBackground: string;
  darkBackground: string;
  backgroundModes: readonly BackgroundMode[];
  pageType?: string;
};

type ProgressListener = (progress: number, visibilityChanged: boolean) => void;
const progressListeners = new Set<ProgressListener>();
let lastProgress = -1;
let stopProgress: (() => void) | undefined;

// The header and dock hydrate independently. Share one read phase and only
// remeasure the scroll range when the viewport or document changes size.
function watchPageProgress() {
  let frame = 0;
  let scrollIdle = 0;
  let qualityFrame = 0;
  let previousFrame = 0;
  const recentFrames: number[] = [];
  let scrollable: number | null = null;
  const update = () => {
    frame = 0;
    scrollable ??= Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
    const progress = scrollable ? Math.min(100, Math.max(0, Math.round(window.scrollY / scrollable * 100))) : 0;
    if (progress === lastProgress) return;
    const visibilityChanged = lastProgress < 0 || (progress > 0) !== (lastProgress > 0);
    lastProgress = progress;
    progressListeners.forEach((listener) => listener(progress, visibilityChanged));
  };
  const schedule = () => {
    if (!frame) frame = window.requestAnimationFrame(update);
  };
  const invalidate = () => {
    scrollable = null;
    schedule();
  };
  const measureScrollBudget = (time: number) => {
    qualityFrame = 0;
    const root = document.documentElement;
    if (!root.hasAttribute('data-scrolling') || root.dataset.background !== 'snow' || root.dataset.motionBudget === 'limited') {
      previousFrame = 0;
      recentFrames.length = 0;
      return;
    }
    if (previousFrame) {
      recentFrames.push(time - previousFrame);
      if (recentFrames.length > 8) recentFrames.shift();
      // Measure the page, including scrolling/compositing, rather than the
      // intentionally throttled decorative engine. Reuse its existing quality
      // setting only after sustained missed frames on this reader's device.
      if (recentFrames.length === 8 && recentFrames.filter(gap => gap > 25).length >= 3) {
        root.dataset.motionBudget = 'limited';
        previousFrame = 0;
        recentFrames.length = 0;
        return;
      }
    }
    previousFrame = time;
    qualityFrame = window.requestAnimationFrame(measureScrollBudget);
  };
  const onScroll = () => {
    if (!document.documentElement.hasAttribute('data-scrolling')) document.documentElement.setAttribute('data-scrolling', '');
    window.clearTimeout(scrollIdle);
    scrollIdle = window.setTimeout(() => document.documentElement.removeAttribute('data-scrolling'), 350);
    if (!qualityFrame && document.documentElement.dataset.background === 'snow' && document.documentElement.dataset.motionBudget !== 'limited') qualityFrame = window.requestAnimationFrame(measureScrollBudget);
    schedule();
  };
  const observer = new ResizeObserver(invalidate);
  const observePage = () => {
    observer.disconnect();
    observer.observe(document.documentElement);
    observer.observe(document.body);
    invalidate();
  };
  observePage();
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', invalidate);
  window.addEventListener('pageshow', invalidate);
  document.addEventListener('astro:page-load', observePage);
  return () => {
    if (frame) window.cancelAnimationFrame(frame);
    if (qualityFrame) window.cancelAnimationFrame(qualityFrame);
    window.clearTimeout(scrollIdle);
    document.documentElement.removeAttribute('data-scrolling');
    observer.disconnect();
    window.removeEventListener('scroll', onScroll);
    window.removeEventListener('resize', invalidate);
    window.removeEventListener('pageshow', invalidate);
    document.removeEventListener('astro:page-load', observePage);
  };
}

export function subscribePageProgress(listener: ProgressListener) {
  progressListeners.add(listener);
  stopProgress ??= watchPageProgress();
  if (lastProgress >= 0) listener(lastProgress, true);
  return () => {
    progressListeners.delete(listener);
    if (progressListeners.size) return;
    stopProgress?.();
    stopProgress = undefined;
    lastProgress = -1;
  };
}

const DOCK_TRANSLATIONS: Record<
  LocaleVariant,
  {
    exitReadMode: string;
    readMode: string;
    exitReadModeEsc: string;
    tocHierarchy: (depth: string) => string;
    toComment: string;
    switchLang: (currentName: string, nextName: string) => string;
    switchLangAria: (curBadge: string, nextBadge: string) => string;
    expandAside: string;
    collapseAside: string;
    hideSettings: string;
    expandSettings: string;
    toLightMode: string;
    toDarkMode: string;
    toggleBg: string;
    hideDock: string;
    backToTop: string;
    toggleMusicPocket: string;
    musicPocketActive: string;
  }
> = {
  'zh-CN': {
    exitReadMode: '退出阅读模式',
    readMode: '阅读模式',
    exitReadModeEsc: '退出阅读模式 (Esc)',
    tocHierarchy: (d) => `目录层级 (${d === 'all' ? '全部' : `${d}级`}) / 文章目录`,
    toComment: '直达评论',
    switchLang: (c, n) => `切换语言 (当前: ${c}，点击切换为: ${n})`,
    switchLangAria: (cb, nb) => `切换语言 (${cb} ⇋ ${nb})`,
    expandAside: '展开侧栏',
    collapseAside: '收起侧栏',
    hideSettings: '收起设置',
    expandSettings: '展开设置',
    toLightMode: '切换到浅色模式',
    toDarkMode: '切换到深色模式',
    toggleBg: '切换背景',
    hideDock: '隐藏选单',
    backToTop: '返回顶部',
    toggleMusicPocket: '随身音乐口袋',
    musicPocketActive: '隐藏音乐口袋',
  },
  'zh-Hant': {
    exitReadMode: '退出閱讀模式',
    readMode: '閱讀模式',
    exitReadModeEsc: '退出閱讀模式 (Esc)',
    tocHierarchy: (d) => `目錄層級 (${d === 'all' ? '全部' : `${d}級`}) / 文章目錄`,
    toComment: '直達評論',
    switchLang: (c, n) => `切換語言 (當前: ${c}，點擊切換為: ${n})`,
    switchLangAria: (cb, nb) => `切換語言 (${cb} ⇋ ${nb})`,
    expandAside: '展開側欄',
    collapseAside: '收起側欄',
    hideSettings: '收起設定',
    expandSettings: '展開設定',
    toLightMode: '切換到淺色模式',
    toDarkMode: '切換到深色模式',
    toggleBg: '切換背景',
    hideDock: '隱藏選單',
    backToTop: '返回頂部',
    toggleMusicPocket: '隨身音樂口袋',
    musicPocketActive: '隱藏音樂口袋',
  },
  en: {
    exitReadMode: 'Exit Reading Mode',
    readMode: 'Reading Mode',
    exitReadModeEsc: 'Exit Reading Mode (Esc)',
    tocHierarchy: (d) => `TOC Depth (${d === 'all' ? 'All' : `Level ${d}`}) / Article Outline`,
    toComment: 'Jump to Comments',
    switchLang: (c, n) => `Switch Language (Current: ${c}, Click for: ${n})`,
    switchLangAria: (cb, nb) => `Switch Language (${cb} ⇋ ${nb})`,
    expandAside: 'Expand Sidebar',
    collapseAside: 'Collapse Sidebar',
    hideSettings: 'Hide Quick Actions',
    expandSettings: 'Show Quick Actions',
    toLightMode: 'Switch to Light Mode',
    toDarkMode: 'Switch to Dark Mode',
    toggleBg: 'Toggle Background',
    hideDock: 'Hide Quick Menu',
    backToTop: 'Back to Top',
    toggleMusicPocket: 'Music Pocket',
    musicPocketActive: 'Hide Music Pocket',
  },
  fr: {
    exitReadMode: 'Quitter le mode lecture',
    readMode: 'Mode lecture',
    exitReadModeEsc: 'Quitter le mode lecture (Échap)',
    tocHierarchy: (d) => `Niveaux TdM (${d === 'all' ? 'Tous' : `Niveau ${d}`}) / Sommaire`,
    toComment: 'Aller aux commentaires',
    switchLang: (c, n) => `Changer de langue (Actuel : ${c}, Cliquez pour : ${n})`,
    switchLangAria: (cb, nb) => `Changer de langue (${cb} ⇋ ${nb})`,
    expandAside: 'Afficher la barre latérale',
    collapseAside: 'Masquer la barre latérale',
    hideSettings: 'Masquer les raccourcis',
    expandSettings: 'Afficher les raccourcis',
    toLightMode: 'Passer au mode clair',
    toDarkMode: 'Passer au mode sombre',
    toggleBg: 'Changer le fond',
    hideDock: 'Masquer le menu',
    backToTop: 'Retour en haut',
    toggleMusicPocket: 'Lecteur de musique',
    musicPocketActive: 'Masquer le lecteur de musique',
  },
  es: {
    exitReadMode: 'Salir del modo lectura',
    readMode: 'Modo lectura',
    exitReadModeEsc: 'Salir del modo lectura (Esc)',
    tocHierarchy: (d) => `Nivel del índice (${d === 'all' ? 'Todos' : `Nivel ${d}`}) / Índice`,
    toComment: 'Ir a comentarios',
    switchLang: (c, n) => `Cambiar de idioma (Actual: ${c}, Clic para: ${n})`,
    switchLangAria: (cb, nb) => `Cambiar de idioma (${cb} ⇋ ${nb})`,
    expandAside: 'Mostrar barra lateral',
    collapseAside: 'Ocultar barra lateral',
    hideSettings: 'Ocultar accesos rápidos',
    expandSettings: 'Mostrar accesos rápidos',
    toLightMode: 'Cambiar a modo claro',
    toDarkMode: 'Cambiar a modo oscuro',
    toggleBg: 'Cambiar fondo',
    hideDock: 'Ocultar menú rápido',
    backToTop: 'Volver arriba',
    toggleMusicPocket: 'Reproductor de música',
    musicPocketActive: 'Ocultar reproductor de música',
  },
  de: {
    exitReadMode: 'Lesemodus beenden',
    readMode: 'Lesemodus',
    exitReadModeEsc: 'Lesemodus beenden (Esc)',
    tocHierarchy: (d) => `Gliederungsebene (${d === 'all' ? 'Alle' : `Stufe ${d}`}) / Inhalt`,
    toComment: 'Zu den Kommentaren',
    switchLang: (c, n) => `Sprache wechseln (Aktuell: ${c}, Klick für: ${n})`,
    switchLangAria: (cb, nb) => `Sprache wechseln (${cb} ⇋ ${nb})`,
    expandAside: 'Seitenleiste ausklappen',
    collapseAside: 'Seitenleiste einklappen',
    hideSettings: 'Schnellaktionen schließen',
    expandSettings: 'Schnellaktionen öffnen',
    toLightMode: 'Zum hellen Modus wechseln',
    toDarkMode: 'Zum dunklen Modus wechseln',
    toggleBg: 'Hintergrund wechseln',
    hideDock: 'Menü ausblenden',
    backToTop: 'Nach oben scrollen',
    toggleMusicPocket: 'Musik-Player',
    musicPocketActive: 'Musik-Player ausblenden',
  },
};

export function ThemeDock(_props: ThemeDockProps) {
  /* progress 改为 DOM ref 直写，避免每帧 setProgress 触发 re-render */
  const dockProgressElRef = useRef<HTMLSpanElement | null>(null);
  const dockRotateSvgRef = useRef<SVGSVGElement | null>(null);
  const dockGoUpBtnRef = useRef<HTMLButtonElement | null>(null);
  const [configOpen, setConfigOpen] = useState(false);
  const [theme, setTheme] = useState<ThemeMode>('light');
  const [asideCollapsed, setAsideCollapsed] = useState(false);
  const [background, setBackground] = useState(_props.defaultBackground);
  const [panelHidden, setPanelHidden] = useState(true);
  const [readMode, setReadMode] = useState(false);
  // Locale state: initialize consistently to 'zh-CN' to prevent SSR hydration mismatch #418; useEffect syncs stored locale
  const [locale, setLocale] = useState<LocaleVariant>('zh-CN');
  const [tocDepth, setTocDepth] = useState('all');
  const [musicPocketVisible, setMusicPocketVisible] = useState(true);

  const isPost = _props.pageType === 'post';
  const isDoc = _props.pageType === 'doc' || _props.pageType === 'standards';

  const emitActivity = (message: string, overrideLocale?: LocaleVariant) => {
    if (typeof window !== 'undefined') {
      const activeLocale = overrideLocale || locale;
      const translated = convertText(message, activeLocale);
      window.dispatchEvent(new CustomEvent('shijianus:activity', { detail: { message: translated } }));
    }
  };

  useEffect(() => {
    const saved = (typeof localStorage !== 'undefined' && localStorage.getItem('shijianus-toc-depth-filter')) || 'all';
    setTocDepth(saved);

    const onDepthChanged = (e: Event) => {
      const detail = (e as CustomEvent<string>).detail;
      if (detail) setTocDepth(detail);
    };

    window.addEventListener('shijianus:toc-depth-changed', onDepthChanged as EventListener);
    return () => {
      window.removeEventListener('shijianus:toc-depth-changed', onDepthChanged as EventListener);
    };
  }, []);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem('shijianus-music-pocket-visible');
      if (saved === 'false') {
        setMusicPocketVisible(false);
      } else {
        setMusicPocketVisible(true);
      }
    } catch {}

    const onMusicPocketVis = (e: Event) => {
      const detail = (e as CustomEvent<{ visible?: boolean }>).detail;
      if (detail && typeof detail.visible === 'boolean') {
        setMusicPocketVisible(detail.visible);
      }
    };

    window.addEventListener('shijianus:music-pocket-visibility-change', onMusicPocketVis as EventListener);
    return () => {
      window.removeEventListener('shijianus:music-pocket-visibility-change', onMusicPocketVis as EventListener);
    };
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    const nextTheme = (readStorage('shijianus-theme') as ThemeMode | null) ?? (root.dataset.theme as ThemeMode | undefined) ?? 'light';
    const nextAside = readStorage('shijianus-aside') ?? root.dataset.aside ?? 'expanded';
    const nextBackground = readStorage('shijianus-background') ?? root.dataset.background ?? _props.defaultBackground;
    const nextLocale = readStoredLocaleVariant();
    const isReadMode = document.body.classList.contains('read-mode');

    root.dataset.theme = nextTheme;
    root.dataset.aside = nextAside;
    root.dataset.readmode = isReadMode ? 'true' : 'false';

    setTheme(nextTheme);
    setAsideCollapsed(nextAside === 'collapsed');
    setBackground(visibleBackground(nextBackground));
    setLocale(nextLocale);
    setReadMode(isReadMode);

    const onThemeChange = (event: Event) => {
      const detail = (event as CustomEvent<ThemeMode>).detail;
      setTheme(detail ?? 'light');
    };

    const onBackgroundChange = (event: Event) => {
      const detail = (event as CustomEvent<string>).detail;
      setBackground(detail || _props.defaultBackground);
    };

    const onToggleTheme = () => {
      toggleTheme();
    };

    window.addEventListener('shijianus:themechange', onThemeChange as EventListener);
    window.addEventListener('shijianus:backgroundchange', onBackgroundChange as EventListener);
    window.addEventListener('shijianus:toggle-theme', onToggleTheme);

    return () => {
      window.removeEventListener('shijianus:themechange', onThemeChange as EventListener);
      window.removeEventListener('shijianus:backgroundchange', onBackgroundChange as EventListener);
      window.removeEventListener('shijianus:toggle-theme', onToggleTheme);
    };
  }, [_props.defaultBackground, _props.darkBackground]);

  useEffect(() => {
    const stored = readStoredLocaleVariant();
    if (stored && stored !== 'zh-CN') {
      setLocale(stored);
    }
    const onLocaleChange = (event: Event) => {
      const detail = (event as CustomEvent).detail;
      const raw = typeof detail === 'string' ? detail : (detail?.locale || detail?.variant);
      if (raw) {
        setLocale(normaliseLocaleVariant(raw));
      }
    };
    window.addEventListener('shijianus:localechange', onLocaleChange as EventListener);
    return () => window.removeEventListener('shijianus:localechange', onLocaleChange as EventListener);
  }, []);

  useEffect(() => subscribePageProgress((progress, visibilityChanged) => {
    const percentEl = dockProgressElRef.current;
    const rotateSvg = dockRotateSvgRef.current;
    if (percentEl) percentEl.textContent = String(progress);
    if (rotateSvg) rotateSvg.style.transform = `rotate(${progress * 3.6}deg)`;

    const goUpBtn = dockGoUpBtnRef.current;
    if (!visibilityChanged || !goUpBtn) return;
    const show = progress > 0;
    goUpBtn.classList.toggle('show', show);
    goUpBtn.style.opacity = show ? '1' : '0';
    goUpBtn.style.visibility = show ? 'visible' : 'hidden';
    goUpBtn.style.height = show ? '35px' : '0';
    goUpBtn.style.marginTop = show ? '0' : '-4px';
    goUpBtn.style.padding = show ? '' : '0';
    goUpBtn.style.border = show ? '' : 'none';
  }), []);

  const jumpToTop = () => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
    emitActivity('已回到页面顶部');
  };

  const toggleTheme = () => {
    // The DOM updates synchronously; React state may still represent a previous click.
    const nextTheme: ThemeMode = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    applyThemeWithBackground(nextTheme, {
      defaultBackground: _props.defaultBackground,
      darkBackground: _props.darkBackground,
    });
    emitActivity(nextTheme === 'dark' ? '已切换为深色模式' : '已切换为浅色模式');
  };

  const toggleAside = () => {
    const nextAside = asideCollapsed ? 'expanded' : 'collapsed';
    syncAside(nextAside);
    setAsideCollapsed(nextAside === 'collapsed');
    emitActivity(nextAside === 'collapsed' ? '已收起侧栏' : '已展开侧栏');
  };

  const toggleBackground = () => {
    if (!_props.backgroundModes.length) return;
    if (_props.backgroundModes.length <= 1) {
      emitActivity('当前为统一纯色背景');
      return;
    }
    const currentIndex = _props.backgroundModes.findIndex(mode => mode.id === background);
    const nextIndex = (currentIndex + 1) % _props.backgroundModes.length;
    const nextBackground = _props.backgroundModes[nextIndex].id;
    
    markBackgroundAsManual(nextBackground);
    setBackground(nextBackground);
    emitActivity(`已切换背景：${_props.backgroundModes[nextIndex].label}`);
  };

  const handleToggleReadMode = () => {
    const next = !readMode;
    document.body.classList.toggle('read-mode', next);
    document.documentElement.dataset.readmode = next ? 'true' : 'false';
    setReadMode(next);
    window.dispatchEvent(new CustomEvent('shijianus:readmode-changed', { detail: next }));
    emitActivity(next ? '已开启阅读模式' : '已退出阅读模式');
  };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && readMode) {
        handleToggleReadMode();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [readMode]);

  const persona = ensureUserPersona();
  const candidatePair = persona?.candidatePair || (['zh-CN', 'zh-Hant'] as const);
  const currentBadge = getLocaleBadge(locale);
  const targetLocale = locale === candidatePair[0] ? candidatePair[1] : candidatePair[0];
  const nextBadge = getLocaleBadge(targetLocale);

  const handleToggleLocale = () => {
    const next = toggleLocaleVariant(locale);
    setLocale(next);
    const meta = LOCALE_METADATA[next];
    emitActivity(`已切换语言：${meta ? meta.nativeName : next}`, next);
  };

  const handleToggleTocDepth = () => {
    if (typeof window === 'undefined') return;
    if (window.innerWidth <= 1200) {
      window.dispatchEvent(new CustomEvent('shijianus:toggle-mobile-toc'));
      emitActivity('已打开文章目录抽屉');
      return;
    }

    const depthLevels = ['all', '1', '2', '3'];
    const depthLabels: Record<string, string> = {
      'all': '全部层级',
      '1': '仅展示 1 级大纲',
      '2': '展示至 2 级标题',
      '3': '展示至 3 级标题',
    };

    const currentIndex = depthLevels.indexOf(tocDepth);
    const nextIndex = (currentIndex + 1) % depthLevels.length;
    const nextDepth = depthLevels[nextIndex]!;
    setTocDepth(nextDepth);
    localStorage.setItem('shijianus-toc-depth-filter', nextDepth);
    window.dispatchEvent(new CustomEvent('shijianus:toggle-toc-depth', { detail: nextDepth }));
    emitActivity(`已切换目录深度：${depthLabels[nextDepth] || '全部层级'}`);
  };

  const handleJumpToComment = (e: React.MouseEvent) => {
    e.preventDefault();
    const commentEl = document.getElementById('post-comment') || document.querySelector('.post-comment') || document.getElementById('vcomments');
    if (commentEl) {
      commentEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
      commentEl.classList.remove('target-pulse');
      void (commentEl as HTMLElement).offsetWidth;
      commentEl.classList.add('target-pulse');
      emitActivity('已定位至评论区');
    } else {
      emitActivity('当前页面暂无评论区');
    }
  };

  const handleToggleConfig = () => {
    setConfigOpen((prev) => {
      const next = !prev;
      emitActivity(next ? '已展开快捷工具栏' : '已收起快捷工具栏');
      return next;
    });
  };

  const handleHideRightside = (e: React.MouseEvent) => {
    e.stopPropagation();
    setPanelHidden(true);
    setConfigOpen(false);
    emitActivity('已收起快捷菜单（鼠标移至屏幕右侧可重新唤出）');
  };

  const handleToggleMusicPocket = () => {
    const next = !musicPocketVisible;
    setMusicPocketVisible(next);
    try {
      window.localStorage.setItem('shijianus-music-pocket-visible', String(next));
    } catch {}
    window.dispatchEvent(new CustomEvent('shijianus:toggle-music-pocket', { detail: { visible: next } }));
    emitActivity(next ? '已开启随身音乐口袋' : '已隐藏随身音乐口袋');
  };

  const tD = DOCK_TRANSLATIONS[locale] || DOCK_TRANSLATIONS['zh-CN'];

  return (
    <>
      {readMode && (
        <button 
          type="button"
          className="exit-readmode" 
          onClick={handleToggleReadMode}
          title={tD.exitReadModeEsc}
          aria-label={tD.exitReadModeEsc}
        >
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <line x1="18" y1="6" x2="6" y2="18"></line>
            <line x1="6" y1="6" x2="18" y2="18"></line>
          </svg>
        </button>
      )}
      <div 
        id="rightside" 
        className={`${configOpen ? 'config-open' : ''} ${panelHidden ? '' : 'panel-out'}`} 
        onMouseEnter={() => {
          if (panelHidden) setPanelHidden(false);
        }}
      >
        <div id="rightside-config-hide" className={configOpen || readMode ? 'show' : ''}>
          {isPost && !isDoc && (
            <>
              <button
                type="button"
                id="readmode"
                title={readMode ? tD.exitReadMode : tD.readMode}
                aria-label={readMode ? tD.exitReadMode : tD.readMode}
                className={readMode ? 'is-active' : ''}
                onClick={handleToggleReadMode}
              >
                <svg className="rightside-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"></path>
                  <path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"></path>
                </svg>
              </button>

              <button
                type="button"
                id="mobile-toc-button"
                className={`close ${tocDepth !== 'all' ? 'is-active' : ''}`}
                title={tD.tocHierarchy(tocDepth)}
                aria-label={tD.tocHierarchy(tocDepth)}
                onClick={handleToggleTocDepth}
                style={{ position: 'relative' }}
              >
                <svg className="rightside-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="8" y1="6" x2="21" y2="6"></line>
                  <line x1="8" y1="12" x2="21" y2="12"></line>
                  <line x1="8" y1="18" x2="21" y2="18"></line>
                  <line x1="3" y1="6" x2="3.01" y2="6"></line>
                  <line x1="3" y1="12" x2="3.01" y2="12"></line>
                  <line x1="3" y1="18" x2="3.01" y2="18"></line>
                </svg>
                <span className="dock-depth-badge">{tocDepth === 'all' ? (locale === 'en' ? 'All' : locale === 'fr' ? 'Tous' : locale === 'de' ? 'Alle' : locale === 'es' ? 'Todo' : '全') : `${tocDepth}`}</span>
              </button>

              <a id="to_comment" href="#post-comment" title={tD.toComment} aria-label={tD.toComment} onClick={handleJumpToComment}>
                <svg className="rightside-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path>
                </svg>
              </a>

            </>
          )}

          <button
            type="button"
            id="translate"
            className="ignore-opencc"
            data-no-translate="true"
            title={tD.switchLang(LOCALE_METADATA[locale]?.nativeName || locale, LOCALE_METADATA[targetLocale]?.nativeName || targetLocale)}
            aria-label={tD.switchLangAria(currentBadge, nextBadge)}
            onClick={handleToggleLocale}
          >
            {locale === 'zh-CN' || locale === 'zh-Hant' ? (
              <span
                className="dock-translate-badge ignore-opencc"
                data-no-translate="true"
                style={{
                  fontSize: '14px',
                  fontWeight: 800,
                  lineHeight: 1,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  userSelect: 'none',
                  fontFamily: 'system-ui, -apple-system, sans-serif',
                }}
              >
                {currentBadge}
              </span>
            ) : (
              <div style={{ position: 'relative', width: '20px', height: '20px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
                <svg className="rightside-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" style={{ opacity: 0.4 }}>
                  <path d="m5 8 6 6"></path>
                  <path d="m4 14 6-6 2-3"></path>
                  <path d="M2 5h12"></path>
                  <path d="M7 2h1"></path>
                  <path d="m22 22-5-10-5 10"></path>
                  <path d="M14 18h6"></path>
                </svg>
                <span
                  style={{
                    position: 'absolute',
                    fontSize: '10px',
                    fontWeight: 900,
                    lineHeight: 1,
                    letterSpacing: '-0.3px',
                    color: '#ffffff',
                    fontFamily: 'system-ui, -apple-system, sans-serif',
                  }}
                >
                  {currentBadge}
                </span>
              </div>
            )}
          </button>

          <button
            type="button"
            id="hide-aside-btn"
            title={asideCollapsed ? tD.expandAside : tD.collapseAside}
            aria-label={asideCollapsed ? tD.expandAside : tD.collapseAside}
            className={asideCollapsed ? 'is-active' : ''}
            onClick={toggleAside}
          >
            <div style={{ position: 'relative', width: '16px', height: '16px' }}>
              <svg 
                className="rightside-icon" 
                viewBox="0 0 24 24" 
                fill="none" 
                stroke="currentColor" 
                strokeWidth="2" 
                strokeLinecap="round" 
                strokeLinejoin="round"
                style={{ position: 'absolute', top: 0, left: 0, transition: 'transform 0.2s, opacity 0.2s', opacity: asideCollapsed ? 0 : 1, transform: asideCollapsed ? 'scale(0.5)' : 'scale(1)' }}
              >
                <rect width="18" height="18" x="3" y="3" rx="2" ry="2" />
                <path d="M15 3v18" />
                <path d="m8 9 3 3-3 3" />
              </svg>
              <svg 
                className="rightside-icon" 
                viewBox="0 0 24 24" 
                fill="none" 
                stroke="currentColor" 
                strokeWidth="2" 
                strokeLinecap="round" 
                strokeLinejoin="round"
                style={{ position: 'absolute', top: 0, left: 0, transition: 'transform 0.2s, opacity 0.2s', opacity: asideCollapsed ? 1 : 0, transform: asideCollapsed ? 'scale(1)' : 'scale(0.5)' }}
              >
                <rect width="18" height="18" x="3" y="3" rx="2" ry="2" />
                <path d="M15 3v18" />
                <path d="m10 15-3-3 3-3" />
              </svg>
            </div>
          </button>
        </div>

        <div id="rightside-config-show">
          {isPost && !isDoc && (
            <button
              type="button"
              id="mobile-toc-quick"
              className="mobile-toc-quick-btn"
              title={convertText('文章目录', locale)}
              aria-label={convertText('文章目录', locale)}
              onClick={() => {
                window.dispatchEvent(new CustomEvent('shijianus:toggle-mobile-toc'));
                emitActivity('已打开文章目录抽屉');
              }}
            >
              <svg className="rightside-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <line x1="8" y1="6" x2="21" y2="6"></line>
                <line x1="8" y1="12" x2="21" y2="12"></line>
                <line x1="8" y1="18" x2="21" y2="18"></line>
                <line x1="3" y1="6" x2="3.01" y2="6"></line>
                <line x1="3" y1="12" x2="3.01" y2="12"></line>
                <line x1="3" y1="18" x2="3.01" y2="18"></line>
              </svg>
            </button>
          )}

          <button
            type="button"
            id="toggle-music-pocket"
            title={musicPocketVisible ? tD.musicPocketActive : tD.toggleMusicPocket}
            aria-label={musicPocketVisible ? tD.musicPocketActive : tD.toggleMusicPocket}
            className={musicPocketVisible ? 'is-active' : ''}
            onClick={handleToggleMusicPocket}
          >
            <div style={{ position: 'relative', width: '16px', height: '16px' }}>
              <svg 
                className="rightside-icon" 
                viewBox="0 0 24 24" 
                fill="none" 
                stroke="currentColor" 
                strokeWidth="2" 
                strokeLinecap="round" 
                strokeLinejoin="round"
              >
                <path d="M9 18V5l12-2v13" />
                <circle cx="6" cy="18" r="3" />
                <circle cx="18" cy="16" r="3" />
              </svg>
            </div>
          </button>

          <button
            type="button"
            id="rightside-config"
            title={configOpen ? tD.hideSettings : tD.expandSettings}
            aria-label={configOpen ? tD.hideSettings : tD.expandSettings}
            aria-expanded={configOpen}
            className={configOpen ? 'is-active' : ''}
            onClick={handleToggleConfig}
          >
            <div style={{ position: 'relative', width: '16px', height: '16px' }}>
              <svg 
                className="rightside-icon" 
                viewBox="0 0 24 24" 
                fill="none" 
                stroke="currentColor" 
                strokeWidth="2" 
                strokeLinecap="round" 
                strokeLinejoin="round"
                style={{ position: 'absolute', top: 0, left: 0, transition: 'transform 0.3s, opacity 0.3s', opacity: configOpen ? 0 : 1, transform: configOpen ? 'scale(0.5) rotate(-90deg)' : 'scale(1) rotate(0)' }}
              >
                <circle cx="12" cy="12" r="3"></circle>
                <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"></path>
              </svg>
              <svg 
                className="rightside-icon" 
                viewBox="0 0 24 24" 
                fill="none" 
                stroke="currentColor" 
                strokeWidth="2" 
                strokeLinecap="round" 
                strokeLinejoin="round"
                style={{ position: 'absolute', top: 0, left: 0, transition: 'transform 0.3s, opacity 0.3s', opacity: configOpen ? 1 : 0, transform: configOpen ? 'scale(1) rotate(0)' : 'scale(0.5) rotate(90deg)' }}
              >
                <line x1="18" y1="6" x2="6" y2="18"></line>
                <line x1="6" y1="6" x2="18" y2="18"></line>
              </svg>
            </div>
          </button>

          <button
            type="button"
            id="darkmode"
            title={theme === 'dark' ? tD.toLightMode : tD.toDarkMode}
            aria-label={theme === 'dark' ? tD.toLightMode : tD.toDarkMode}
            className={theme === 'dark' ? 'is-active' : ''}
            onClick={toggleTheme}
          >
            <div style={{ position: 'relative', width: '16px', height: '16px' }}>
              <svg 
                className="rightside-icon" 
                viewBox="0 0 24 24" 
                fill="none" 
                stroke="currentColor" 
                strokeWidth="2" 
                strokeLinecap="round" 
                strokeLinejoin="round"
                style={{ position: 'absolute', top: 0, left: 0, transition: 'transform 0.3s, opacity 0.3s', opacity: theme === 'dark' ? 0 : 1, transform: theme === 'dark' ? 'scale(0.5) rotate(-45deg)' : 'scale(1) rotate(0)' }}
              >
                <circle cx="12" cy="12" r="5"></circle>
                <line x1="12" y1="1" x2="12" y2="3"></line>
                <line x1="12" y1="21" x2="12" y2="23"></line>
                <line x1="4.22" y1="4.22" x2="5.64" y2="5.64"></line>
                <line x1="18.36" y1="18.36" x2="19.78" y2="19.78"></line>
                <line x1="1" y1="12" x2="3" y2="12"></line>
                <line x1="21" y1="12" x2="23" y2="12"></line>
                <line x1="4.22" y1="19.78" x2="5.64" y2="18.36"></line>
                <line x1="18.36" y1="5.64" x2="19.78" y2="4.22"></line>
              </svg>
              <svg 
                className="rightside-icon" 
                viewBox="0 0 24 24" 
                fill="none" 
                stroke="currentColor" 
                strokeWidth="2" 
                strokeLinecap="round" 
                strokeLinejoin="round"
                style={{ position: 'absolute', top: 0, left: 0, transition: 'transform 0.3s, opacity 0.3s', opacity: theme === 'dark' ? 1 : 0, transform: theme === 'dark' ? 'scale(1) rotate(0)' : 'scale(0) rotate(45deg)' }}
              >
                <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"></path>
              </svg>
            </div>
          </button>

          <button
            type="button"
            id="background-mode"
            title={tD.toggleBg}
            aria-label={tD.toggleBg}
            onClick={toggleBackground}
          >
            <div style={{ position: 'relative', width: '16px', height: '16px' }}>
              <svg 
                className="rightside-icon" 
                viewBox="0 0 24 24" 
                fill="none" 
                stroke="currentColor" 
                strokeWidth="2" 
                strokeLinecap="round" 
                strokeLinejoin="round"
                style={{ position: 'absolute', top: 0, left: 0, transition: 'transform 0.3s', transform: 'rotate(0deg)' }}
                ref={dockRotateSvgRef}
              >
                <circle cx="13.5" cy="6.5" r=".5" fill="currentColor"></circle>
                <circle cx="17.5" cy="10.5" r=".5" fill="currentColor"></circle>
                <circle cx="8.5" cy="7.5" r=".5" fill="currentColor"></circle>
                <circle cx="6.5" cy="12.5" r=".5" fill="currentColor"></circle>
                <path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.554C21.965 6.012 17.461 2 12 2z"></path>
              </svg>
            </div>
          </button>

          <button
            type="button"
            id="hide-rightside-btn"
            title={tD.hideDock}
            aria-label={tD.hideDock}
            onClick={handleHideRightside}
          >
            <svg className="rightside-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="9 18 15 12 9 6"></polyline>
            </svg>
          </button>

          <button
            type="button"
            id="go-up"
            title={tD.backToTop}
            aria-label={tD.backToTop}
            onClick={jumpToTop}
            ref={dockGoUpBtnRef}
            style={{ 
              opacity: 0,
              visibility: 'hidden',
              height: '0',
              marginTop: '-4px',
              padding: '0',
              border: 'none',
              overflow: 'hidden',
              transition: 'opacity 0.3s cubic-bezier(0.25, 0.46, 0.45, 0.94), height 0.3s, visibility 0.3s'
            }}
          >
            <span id="percent" style={{ position: 'absolute', right: '2px', bottom: '1px', fontSize: '9px', fontWeight: 800 }} ref={dockProgressElRef}>0</span>
            <svg className="rightside-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <line x1="12" y1="19" x2="12" y2="5"></line>
              <polyline points="5 12 12 5 19 12"></polyline>
            </svg>
          </button>
        </div>
      </div>
    </>
  );
}
