import type { AreaSize } from './types.ts';

// The size in the screen's own pixels, the theme and the time zone that a screen is drawn with, or those
// of the window for null.
export function readAreaSize(area: HTMLElement | null): AreaSize {
  const root = globalThis.document.documentElement;
  const ratio = globalThis.devicePixelRatio;
  const width = (area?.clientWidth ?? globalThis.innerWidth) * ratio;
  const height = (area?.clientHeight ?? globalThis.innerHeight) * ratio;

  const isDark =
    root.dataset['theme'] === undefined
      ? globalThis.matchMedia('(prefers-color-scheme: dark)').matches
      : root.dataset['theme'] === 'dark';

  return {
    width: Math.max(1, Math.round(width)),
    height: Math.max(1, Math.round(height)),
    pixelRatio: ratio,
    theme: isDark ? 'dark' : 'light',
    zone: new Intl.DateTimeFormat().resolvedOptions().timeZone,
  };
}
