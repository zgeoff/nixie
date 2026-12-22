import type { LiveEvent, PageView } from '../types.ts';
import type { StartTimer } from '../utils/start-platform-timer.ts';
import { isRoutineEvent } from './is-routine-event.ts';
import type { FollowLive, SubscribeToWake } from './run-live-connection.ts';
import { runLiveConnection } from './run-live-connection.ts';

export type LiveListener = (event: LiveEvent) => Promise<void> | void;

export interface LiveFeed {
  // keeps the stream open until the returned function runs
  readonly retain: () => () => void;

  // sends each event to the listener until the returned function runs. A listener that reads after
  // an event returns that read, and the page has caught up only once it ends.
  readonly subscribe: (onEvent: LiveListener) => () => void;
  readonly isAvailable: () => boolean;
  readonly subscribeToAvailability: (onChange: () => void) => () => void;

  // whether the page may show an old state, from when it leaves the screen until it is back, its
  // stream has opened and every read since has ended
  readonly isCatchingUp: () => boolean;
  readonly subscribeToCatchUp: (onChange: () => void) => () => void;
}

export interface LiveFeedOptions {
  readonly follow: FollowLive;
  readonly startTimer: StartTimer;

  // reads again what watches an event of this kind, or every watched read for null, and settles
  // once the reads end
  readonly invalidate: (eventKind: string | null) => Promise<void>;
  readonly page: PageView;
  readonly onRefused: () => void;
  readonly subscribeToWake: SubscribeToWake;
}

const unavailableAfterFailures = 3;

// One return to the screen: whether its stream is open, and how many reads still run.
interface CatchUp {
  isOpened: boolean;
  reads: number;
}

interface FeedState {
  retained: number;
  controller: AbortController | null;
  isAvailable: boolean;
  stopFallback: (() => void) | null;
  catchUp: CatchUp | null;
}

// The one stream of a tab, open while any page retains it and the tab is on screen. A first open or a
// reconnect reads every watched read again, because a change committed while the stream was away
// reached no listener.
export function createLiveFeed(options: LiveFeedOptions): LiveFeed {
  const state: FeedState = {
    retained: 0,
    controller: null,
    isAvailable: true,
    stopFallback: null,
    catchUp: options.page.isShown() ? null : { isOpened: false, reads: 0 },
  };

  const listeners = new Set<LiveListener>();
  const availabilityListeners = new Set<() => void>();
  const catchUpListeners = new Set<() => void>();

  // A read that starts while the page catches up counts, whatever started it, because it may replace
  // one that then ends early.
  const watchRead = async (read: Promise<void> | void): Promise<void> => {
    const catchUp = state.catchUp;

    if (catchUp === null) {
      return;
    }

    catchUp.reads += 1;

    await Promise.allSettled([read]);

    catchUp.reads -= 1;

    if (catchUp.isOpened && catchUp.reads === 0 && state.catchUp === catchUp) {
      state.catchUp = null;

      for (const listener of catchUpListeners) {
        listener();
      }
    }
  };

  const setAvailable = (isAvailable: boolean): void => {
    if (state.isAvailable === isAvailable) {
      return;
    }

    state.isAvailable = isAvailable;

    for (const listener of availabilityListeners) {
      listener();
    }

    if (isAvailable) {
      state.stopFallback?.();
      state.stopFallback = null;
    } else {
      state.stopFallback = startFallback(options);
    }
  };

  const open = (): void => {
    const controller = new AbortController();

    state.controller = controller;

    void runLiveConnection({
      follow: options.follow,
      signal: controller.signal,
      startTimer: options.startTimer,
      page: options.page,
      onHidden: () => {
        const wasCatchingUp = state.catchUp !== null;

        state.catchUp = { isOpened: false, reads: 0 };

        // The fallback reads stop with the page off screen. The next failed attempt after its return
        // starts them again.
        setAvailable(true);

        if (!wasCatchingUp) {
          for (const listener of catchUpListeners) {
            listener();
          }
        }
      },
      onOpened: () => {
        setAvailable(true);

        if (state.catchUp !== null) {
          state.catchUp.isOpened = true;
        }

        void watchRead(options.invalidate(null));
      },
      onEvent: (event) => {
        if (event.kind === 'event' && !isRoutineEvent(event.event)) {
          void watchRead(options.invalidate(event.event.eventKind));
        }

        for (const listener of listeners) {
          void watchRead(listener(event));
        }
      },
      onAttempt: (failures) => {
        // the reads since the stream opened may miss what came after it broke
        if (state.catchUp !== null) {
          state.catchUp.isOpened = false;
        }

        if (failures >= unavailableAfterFailures) {
          setAvailable(false);
        }
      },
      onRefused: options.onRefused,
      subscribeToWake: options.subscribeToWake,
    });
  };

  const close = (): void => {
    state.controller?.abort();
    state.controller = null;
    state.stopFallback?.();
    state.stopFallback = null;
    state.isAvailable = true;
  };

  return {
    retain: () => {
      const hold = { isHeld: true };

      state.retained += 1;

      if (state.controller === null) {
        open();
      }

      return () => {
        if (!hold.isHeld) {
          return;
        }

        hold.isHeld = false;
        state.retained -= 1;

        if (state.retained === 0) {
          close();
        }
      };
    },
    subscribe: (onEvent) => {
      listeners.add(onEvent);

      return () => {
        listeners.delete(onEvent);
      };
    },
    isAvailable: () => state.isAvailable,
    subscribeToAvailability: (onChange) => {
      availabilityListeners.add(onChange);

      return () => {
        availabilityListeners.delete(onChange);
      };
    },
    isCatchingUp: () => state.catchUp !== null,
    subscribeToCatchUp: (onChange) => {
      catchUpListeners.add(onChange);

      return () => {
        catchUpListeners.delete(onChange);
      };
    },
  };
}

// While live updates are unavailable, the client reads every watched read again on this period.
export const liveFallbackMs = 60_000;

// Reads every watched read again each period until the returned function stops it.
function startFallback(options: LiveFeedOptions): () => void {
  const state = { stop: (): void => {}, isStopped: false };

  const arm = (): void => {
    state.stop = options.startTimer(() => {
      if (state.isStopped) {
        return;
      }

      void options.invalidate(null);
      arm();
    }, liveFallbackMs);
  };

  arm();

  return () => {
    state.isStopped = true;

    state.stop();
  };
}
