import type { RefObject } from 'react';
import { useEffect, useRef } from 'react';
import { pickActDone } from '../act/read-done.ts';
import { useNixieClient } from '../utils/use-nixie-client.ts';
import { createSeenWatch } from './create-seen-watch.ts';

// A card counts as on screen once this share of it shows. An entry can say it intersects while none
// of the card shows, when the card only touches the edge of the viewport.
const VISIBLE_RATIO = 0.5;

// Tells nixie once that an open card was on screen, so whoever asked can tell it was seen. nixie
// keeps the first report. Attach the returned ref to the card's element.
export function useCardSeen(questionID: string, isOpen: boolean): RefObject<HTMLElement | null> {
  const nixie = useNixieClient();
  const ref = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const element = ref.current;

    if (!isOpen || element === null || typeof IntersectionObserver === 'undefined') {
      return () => {};
    }

    const handleVisibility = (): void => {
      watch.setVisible(document.visibilityState === 'visible');
    };

    const observer = new IntersectionObserver(
      (entries) => {
        const latest = entries.at(-1);

        if (latest !== undefined) {
          watch.setOnScreen(latest.isIntersecting && latest.intersectionRatio >= VISIBLE_RATIO);
        }
      },
      { threshold: [0, VISIBLE_RATIO] },
    );

    // the watch tries again by itself, each time as the same report
    const clientActionID = crypto.randomUUID();

    const watch = createSeenWatch({
      startTimer: nixie.startTimer,
      writeSeen: async () => {
        const result = await nixie.client.act(
          'kernel.mark-seen',
          { questionID },
          { clientActionID },
        );

        pickActDone('kernel.mark-seen', result);
      },
      onDone: () => {
        observer.disconnect();
        document.removeEventListener('visibilitychange', handleVisibility);
      },
    });

    handleVisibility();

    observer.observe(element);
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      watch.stop();
      observer.disconnect();
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [nixie, isOpen, questionID]);

  return ref;
}
