import type { RefObject } from 'react';
import { useEffect } from 'react';
import { readAreaSize } from './read-area-size.ts';
import type { ScreenFeed } from './types.ts';

// Tells nixie the size and the theme of the area that draws the screen, now and after each change.
export function useReportArea(feed: ScreenFeed, area: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const element = area.current;

    if (element === null) {
      return () => {};
    }

    const report = (): void => {
      feed.setDrawnSize(readAreaSize(element));
    };

    report();

    const size = new ResizeObserver(report);
    const theme = new MutationObserver(report);

    size.observe(element);
    theme.observe(globalThis.document.documentElement, { attributeFilter: ['data-theme'] });

    return () => {
      size.disconnect();
      theme.disconnect();
      feed.setDrawnSize(null);
    };
  }, [area, feed]);
}
