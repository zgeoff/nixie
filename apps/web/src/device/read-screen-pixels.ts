export interface ScreenPixels {
  readonly width: number;
  readonly height: number;

  // device pixels per CSS pixel, so the CSS size is the width divided by it
  readonly pixelRatio: number;

  // the browser's time zone, which the server shows a clock region in for a preview
  readonly timeZone?: string;
  readonly theme?: 'light' | 'dark';
}

// A full screen uses the window. Device view uses the area below the navigation and call bar.
export function readScreenPixels(element?: Element): ScreenPixels {
  const box = element?.getBoundingClientRect();

  return {
    width: Math.max(
      1,
      Math.round((box?.width ?? globalThis.innerWidth) * globalThis.devicePixelRatio),
    ),
    height: Math.max(
      1,
      Math.round((box?.height ?? globalThis.innerHeight) * globalThis.devicePixelRatio),
    ),
    pixelRatio: globalThis.devicePixelRatio,
    timeZone: new Intl.DateTimeFormat().resolvedOptions().timeZone,
    theme: document.documentElement.dataset['theme'] === 'dark' ? 'dark' : 'light',
  };
}
