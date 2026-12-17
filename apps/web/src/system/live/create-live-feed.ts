import type { LiveEvent } from '../types.ts';
import type { StartTimer } from '../utils/start-platform-timer.ts';
import { isRoutineEvent } from './is-routine-event.ts';
import type { FollowLive, SubscribeToWake } from './run-live-connection.ts';
import { runLiveConnection } from './run-live-connection.ts';

export interface LiveFeed {
  // keeps the stream open until the returned function runs
  readonly retain: () => () => void;

  // sends each event to the listener until the returned function runs
  readonly subscribe: (onEvent: (event: LiveEvent) => void) => () => void;
  readonly isAvailable: () => boolean;
  readonly subscribeToAvailability: (onChange: () => void) => () => void;
}

export interface LiveFeedOptions {
  readonly follow: FollowLive;
  readonly startTimer: StartTimer;

  // reads again what watches an event of this kind, or every watched read for null
  readonly invalidate: (eventKind: string | null) => void;
  readonly onRefused: () => void;
  readonly subscribeToWake: SubscribeToWake;
}

const unavailableAfterFailures = 3;

interface FeedState {
  retained: number;
  controller: AbortController | null;
  isAvailable: boolean;
  stopFallback: (() => void) | null;
}

// The one stream of a tab, open while any page retains it. A first open or a reconnect reads every
// watched read again, because a change committed while the stream was away reached no listener.
export function createLiveFeed(options: LiveFeedOptions): LiveFeed {
  const state: FeedState = {
    retained: 0,
    controller: null,
    isAvailable: true,
    stopFallback: null,
  };

  const listeners = new Set<(event: LiveEvent) => void>();
  const availabilityListeners = new Set<() => void>();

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
      onOpened: () => {
        setAvailable(true);

        options.invalidate(null);
      },
      onEvent: (event) => {
        if (event.kind === 'event' && !isRoutineEvent(event.event)) {
          options.invalidate(event.event.eventKind);
        }

        for (const listener of listeners) {
          listener(event);
        }
      },
      onAttempt: (failures) => {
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

      options.invalidate(null);

      arm();
    }, liveFallbackMs);
  };

  arm();

  return () => {
    state.isStopped = true;

    state.stop();
  };
}
