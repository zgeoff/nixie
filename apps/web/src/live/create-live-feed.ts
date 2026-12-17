import type { LiveEvent } from '../types.ts';
import type { StartTimer } from '../utils/start-platform-timer.ts';
import type { FollowLive, SubscribeToWake } from './run-live-connection.ts';
import { runLiveConnection } from './run-live-connection.ts';

export type LiveTopic = 'approvals' | 'activity';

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

  // reads again every read under these topics
  readonly invalidate: (topics: readonly LiveTopic[]) => void;
  readonly onRefused: () => void;
  readonly subscribeToWake: SubscribeToWake;
}

const unavailableAfterFailures = 3;

// Every topic a client reads apart from the conversation, whose view catches up on each open.
export const liveTopics: readonly LiveTopic[] = ['approvals', 'activity'];

interface FeedState {
  retained: number;
  controller: AbortController | null;
  isAvailable: boolean;
  stopFallback: (() => void) | null;
}

// The one stream of a tab, open while any page retains it. A first open or a reconnect reads every
// topic again, because a change committed while the stream was away reached no listener.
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

        options.invalidate(liveTopics);
      },
      onEvent: (event) => {
        if (event.kind === 'changed') {
          options.invalidate(event.topics);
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

// While live updates are unavailable, the client reads each topic again on this period.
export const liveFallbackMs = 60_000;

// Reads every topic again each period until the returned function stops it.
function startFallback(options: LiveFeedOptions): () => void {
  const state = { stop: (): void => {}, isStopped: false };

  const arm = (): void => {
    state.stop = options.startTimer(() => {
      if (state.isStopped) {
        return;
      }

      options.invalidate(liveTopics);

      arm();
    }, liveFallbackMs);
  };

  arm();

  return () => {
    state.isStopped = true;

    state.stop();
  };
}
