import { ignoreRejection } from '@zgeoff/std';
import type { RefObject } from 'react';
import { useEffect, useRef } from 'react';
import type { StartTimer } from '../utils/start-platform-timer';
import { startPlatformTimer } from '../utils/start-platform-timer';
import { useNixieClient } from '../utils/use-nixie-client';

// A card counts as seen once it stays this long on screen, so a quick scroll past counts for nothing.
const seenAfterMs = 2000;

// A card counts as on screen once this share of it shows. An entry can say it intersects while
// none of the card shows, when the card only touches the edge of the viewport.
const visibleRatio = 0.5;

export interface CardSeenOptions {
  readonly proposalID: string;

  // a closed card no longer matters to the assistant, so it reports nothing
  readonly isOpen: boolean;
  readonly startTimer?: StartTimer;
}

// Reports the card once to nixie after it has stayed on screen for 2 seconds in a visible tab. nixie
// keeps the first report of any device. Attach the returned ref to the card's element.
export function useCardSeen(options: CardSeenOptions): RefObject<HTMLElement | null> {
  const client = useNixieClient().client;
  const ref = useRef<HTMLElement | null>(null);
  const startTimer = options.startTimer ?? startPlatformTimer;
  const proposalID = options.proposalID;
  const isOpen = options.isOpen;

  useEffect(() => {
    const element = ref.current;

    if (!isOpen || element === null || typeof IntersectionObserver === 'undefined') {
      return () => {};
    }

    const state: { isOnScreen: boolean; stopTimer: (() => void) | null } = {
      isOnScreen: false,
      stopTimer: null,
    };

    const report = async () => {
      state.stopTimer = null;

      try {
        await client.approvals.markSeen({ proposalID });
      } catch {
        // a failed report keeps watching, so the next time the card shows it reports again
        return;
      }

      observer.disconnect();
      document.removeEventListener('visibilitychange', arm);
    };

    const arm = () => {
      state.stopTimer?.();
      state.stopTimer = null;

      if (state.isOnScreen && document.visibilityState === 'visible') {
        state.stopTimer = startTimer(() => {
          ignoreRejection(report(), 'a failed report runs again when the card next shows');
        }, seenAfterMs);
      }
    };

    const observer = new IntersectionObserver(
      (entries) => {
        const latest = entries.at(-1);

        if (latest !== undefined) {
          state.isOnScreen = latest.isIntersecting && latest.intersectionRatio >= visibleRatio;

          arm();
        }
      },
      { threshold: [0, visibleRatio] },
    );

    observer.observe(element);
    document.addEventListener('visibilitychange', arm);

    return () => {
      state.stopTimer?.();
      observer.disconnect();
      document.removeEventListener('visibilitychange', arm);
    };
  }, [client, isOpen, proposalID, startTimer]);

  return ref;
}
