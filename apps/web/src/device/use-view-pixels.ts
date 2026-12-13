import type { RefObject } from 'react';
import { useEffect } from 'react';
import { readScreenPixels } from './read-screen-pixels';
import { useDeviceFeed } from './use-device-feed';

export function useViewPixels(area?: RefObject<HTMLElement | null>): void {
  const feed = useDeviceFeed();

  useEffect(() => {
    const element = area?.current;

    if (element === null) {
      return () => {};
    }

    const reportSize = (): void => {
      feed.setViewPixels(readScreenPixels(element));
    };

    reportSize();

    // The root holds the theme the user sees, including a choice to follow the system.
    const theme = new MutationObserver(reportSize);

    theme.observe(document.documentElement, { attributeFilter: ['data-theme'] });

    const observer = element === undefined ? null : new ResizeObserver(reportSize);

    if (element === undefined) {
      globalThis.addEventListener('resize', reportSize);
    } else {
      observer?.observe(element);
    }

    return () => {
      theme.disconnect();
      observer?.disconnect();
      globalThis.removeEventListener('resize', reportSize);
      feed.setViewPixels(null);
    };
  }, [area, feed]);
}
