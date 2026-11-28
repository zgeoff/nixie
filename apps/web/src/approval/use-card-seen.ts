import type { RefObject } from 'react';
import { useEffect, useRef } from 'react';
import type { StartTimer } from '../utils/start-platform-timer';
import { startPlatformTimer } from '../utils/start-platform-timer';
import { useNixieClient } from '../utils/use-nixie-client';

// A card counts as seen once it stays this long on screen, so a quick scroll past counts for nothing.
export const seenAfterMs = 2000;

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
      observer.disconnect();
      document.removeEventListener('visibilitychange', arm);

      try {
        await client.approvals.markSeen({ proposalID });
      } catch {
        // a failed report leaves the card unseen until it shows again
      }
    };

    const arm = () => {
      state.stopTimer?.();
      state.stopTimer = null;

      if (state.isOnScreen && document.visibilityState === 'visible') {
        state.stopTimer = startTimer(() => void report(), seenAfterMs);
      }
    };

    const observer = new IntersectionObserver(
      (entries) => {
        const latest = entries.at(-1);

        if (latest !== undefined) {
          state.isOnScreen = latest.isIntersecting;

          arm();
        }
      },
      { threshold: 0.5 },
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
