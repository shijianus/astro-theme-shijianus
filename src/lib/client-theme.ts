import { starfieldEnabled } from '../config/starfield';

export type ThemeMode = 'light' | 'dark';
export type AsideState = 'expanded' | 'collapsed';
export type BackgroundSource = 'auto' | 'manual';
export type CardStyle = 'solid' | 'gray' | 'transparent';

type BackgroundStrategy = {
  defaultBackground: string;
  darkBackground: string;
};

const BACKGROUND_KEY = 'shijianus-background';
const BACKGROUND_SOURCE_KEY = 'shijianus-background-source';
export const CARD_STYLE_KEY = 'shijianus-card-style';
export const TRANSLUCENT_KEY = 'shijianus-translucent';

export function readCardStyle(): CardStyle {
  try {
    if (typeof document !== 'undefined' && document.documentElement.dataset.cardStyle) {
      const docStyle = document.documentElement.dataset.cardStyle;
      if (docStyle === 'solid' || docStyle === 'gray' || docStyle === 'transparent') {
        return docStyle;
      }
    }
  } catch {}
  return 'transparent';
}

export function syncCardStyle(style: CardStyle) {
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.cardStyle = style;
    document.documentElement.dataset.translucent = style === 'solid' ? 'false' : 'true';
  }
  window.dispatchEvent(new CustomEvent('shijianus:cardstylechange', { detail: style }));
  window.dispatchEvent(new CustomEvent('shijianus:translucentchange', { detail: style !== 'solid' }));
}

export function readTranslucent(): boolean {
  return readCardStyle() !== 'solid';
}

export function syncTranslucent(enabled: boolean) {
  syncCardStyle(enabled ? 'gray' : 'solid');
}

function normalizeBackgroundSource(value: string | null | undefined): BackgroundSource | null {
  if (value === 'auto' || value === 'manual') return value;
  return null;
}

export function readStorage(key: string) {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writeStorage(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {}
}

export function syncTheme(nextTheme: ThemeMode) {
  document.documentElement.dataset.theme = nextTheme;
  writeStorage('shijianus-theme', nextTheme);
  window.dispatchEvent(new CustomEvent('shijianus:themechange', { detail: nextTheme }));
}

export function syncAside(nextAside: AsideState) {
  document.documentElement.dataset.aside = nextAside;
  writeStorage('shijianus-aside', nextAside);
  window.dispatchEvent(new CustomEvent('shijianus:asidechange', { detail: nextAside }));
}

// 试验只改变本次显示；恢复星空后仍能读到原来的手动选择。
export function visibleBackground(preference: string) {
  return !starfieldEnabled && preference === 'universe' ? 'clean' : preference;
}

export function syncBackground(preference: string) {
  const background = visibleBackground(preference);
  document.documentElement.dataset.background = background;
  writeStorage(BACKGROUND_KEY, preference);
  window.dispatchEvent(new CustomEvent('shijianus:backgroundchange', { detail: background }));
  return background;
}

export function syncBackgroundWithSource(nextBackground: string, source: BackgroundSource) {
  document.documentElement.dataset.backgroundSource = source;
  writeStorage(BACKGROUND_SOURCE_KEY, source);
  return syncBackground(nextBackground);
}

export function resolveBackgroundSource(
  storedBackground: string | null,
  storedSource: string | null,
  strategy: BackgroundStrategy,
) {
  const normalizedSource = normalizeBackgroundSource(storedSource);
  if (normalizedSource) return normalizedSource;
  if (!storedBackground) return 'auto';
  if (storedBackground === strategy.defaultBackground || storedBackground === strategy.darkBackground) return 'auto';
  return 'manual';
}

const DEPRECATED_BACKGROUNDS = new Set([
  'starfield',
  'daybreak',
  'twilight',
  'grid',
  'nebula',
  'aurora',
  'matrix',
]);

export function resolveInitialBackground(
  theme: ThemeMode,
  storedBackground: string | null,
  strategy: BackgroundStrategy,
  source?: BackgroundSource,
) {
  if (storedBackground && DEPRECATED_BACKGROUNDS.has(storedBackground)) {
    try {
      window.localStorage.removeItem(BACKGROUND_KEY);
      window.localStorage.removeItem(BACKGROUND_SOURCE_KEY);
    } catch {}
    storedBackground = null;
    source = 'auto';
  }
  const backgroundSource = source ?? resolveBackgroundSource(storedBackground, null, strategy);
  if (backgroundSource === 'manual' && storedBackground) return visibleBackground(storedBackground);
  return theme === 'dark' ? strategy.darkBackground : strategy.defaultBackground;
}

export function resolveThemeAwareBackground(
  theme: ThemeMode,
  currentBackground: string,
  strategy: BackgroundStrategy,
  source: BackgroundSource,
) {
  if (source === 'manual') return currentBackground;
  return theme === 'dark' ? strategy.darkBackground : strategy.defaultBackground;
}

export function applyThemeWithBackground(nextTheme: ThemeMode, strategy: BackgroundStrategy) {
  const currentBackground =
    readStorage(BACKGROUND_KEY) ??
    document.documentElement.dataset.background ??
    strategy.defaultBackground;
  const backgroundSource = resolveBackgroundSource(
    currentBackground,
    readStorage(BACKGROUND_SOURCE_KEY) ?? document.documentElement.dataset.backgroundSource ?? null,
    strategy,
  );
  const nextBackground = resolveThemeAwareBackground(nextTheme, currentBackground, strategy, backgroundSource);

  syncTheme(nextTheme);
  return syncBackgroundWithSource(nextBackground, backgroundSource);
}

export function markBackgroundAsManual(nextBackground: string) {
  syncBackgroundWithSource(nextBackground, 'manual');
}
