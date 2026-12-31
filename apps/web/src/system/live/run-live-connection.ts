import { ORPCError } from '@orpc/client';
import { pickSessionFailure } from '../session/pick-session-failure.ts';
import type { LiveEvent, PageView } from '../types.ts';
import type { StartTimer } from '../utils/start-platform-timer.ts';
import { pickReconnectDelay } from './pick-reconnect-delay.ts';
import { waitForDelay } from './wait-for-delay.ts';

export interface LiveFollowInput {
  readonly afterSeq?: number;
  readonly previews: true;
}

export type FollowLive = (
  input: LiveFollowInput,
  signal: AbortSignal,
) => Promise<AsyncIterable<LiveEvent>>;

export type SubscribeToWake = (onWake: () => void) => () => void;

export interface LiveConnectionOptions {
  readonly follow: FollowLive;
  readonly signal: AbortSignal;
  readonly startTimer: StartTimer;

  readonly page: PageView;

  // runs as the page suspends, before the stream has ended
  readonly onSuspended: () => void;

  // runs on each `opened` event, a reconnect included, with the feed's ID
  readonly onOpened: (feedID: string) => void;
  readonly onEvent: (event: LiveEvent) => void;

  // runs once each stream has ended, before the next one starts
  readonly onEnded: () => void;

  // runs after each attempt that the page did not end, with the failures in a row so far
  readonly onAttempt: (failures: number) => void;

  // runs when a stream has not opened by its limit, and keeps waiting for it: a proxy can hold back
  // the answer of a stream it buffers, and never fail it
  readonly onSilent: () => void;

  // runs once when the API refuses the session; the connection then stops for good
  readonly onRefused: () => void;

  // runs when nixie answers that the browser is locked, which the connection waits out
  readonly onLocked: () => void;

  // calls back when a dead connection may hide behind a live one
  readonly subscribeToWake: SubscribeToWake;
}

interface StreamState {
  afterSeq: number | undefined;
  failures: number;
  isRefused: boolean;
  isLocked: boolean;
}

// Follows the stream until the signal aborts, and opens it again after a break from the last
// event it delivered, so a reconnect misses no event and repeats none. Previews are never replayed.
// Each request ends before the next one starts, so a page never holds two.
export async function runLiveConnection(options: LiveConnectionOptions): Promise<void> {
  const state: StreamState = {
    afterSeq: undefined,
    failures: 0,
    isRefused: false,
    isLocked: false,
  };

  const watch = startConnectionWatch(options);

  while (!options.signal.aborted && !state.isRefused) {
    if (watch.isSuspended()) {
      await watch.waitForChange();

      continue;
    }

    const attempt = watch.startAttempt();

    const connected = await readLiveStream(options, state, attempt, watch);

    options.onEnded();

    if (state.isRefused || attempt.aborted) {
      continue;
    }

    state.failures = connected ? 0 : state.failures + 1;

    // the page's own reads would find the browser locked too
    if (state.isLocked) {
      options.onLocked();
    }

    watch.setDisconnected(true);

    if (attempt.aborted) {
      continue;
    }

    if (!state.isLocked) {
      options.onAttempt(state.failures);
    }

    await waitForDelay(pickReconnectDelay(state.failures), options.startTimer, attempt);
  }

  watch.stop();

  if (state.isRefused) {
    options.onRefused();
  }
}

interface ConnectionWatch {
  readonly setDisconnected: (isDisconnected: boolean) => void;
  readonly isSuspended: () => boolean;

  // resolves on the next suspension, return, wake or outer abort
  readonly waitForChange: () => Promise<void>;

  // aborts on the next suspension, return, wake or outer abort, so the loop looks again at once
  readonly startAttempt: () => AbortSignal;
  readonly stop: () => void;
}

function startConnectionWatch(options: LiveConnectionOptions): ConnectionWatch {
  const state = {
    isSuspended: false,
    isDisconnected: false,
    pageSuspended: false,
    onChange: (): void => {},
  };

  const handleChange = (): void => {
    state.onChange();
  };

  const update = (): void => {
    const isSuspended = state.pageSuspended || (state.isDisconnected && !options.page.isShown());

    if (isSuspended === state.isSuspended) {
      return;
    }

    state.isSuspended = isSuspended;

    if (isSuspended) {
      options.onSuspended();
    }

    handleChange();
  };

  const stopPage = options.page.subscribeToSuspension((isSuspended) => {
    state.pageSuspended = isSuspended;

    update();
  });

  const stopVisibility = options.page.subscribe(update);
  const stopWake = options.subscribeToWake(handleChange);

  options.signal.addEventListener('abort', handleChange, { once: true });

  return {
    isSuspended: () => state.isSuspended,
    setDisconnected: (isDisconnected) => {
      state.isDisconnected = isDisconnected;

      update();
    },
    waitForChange: () => {
      const changed = Promise.withResolvers<void>();

      state.onChange = changed.resolve;

      return changed.promise;
    },
    startAttempt: () => {
      const controller = new AbortController();

      state.onChange = () => {
        controller.abort();
      };

      return controller.signal;
    },
    stop: () => {
      options.signal.removeEventListener('abort', handleChange);

      stopVisibility();
      stopPage();
      stopWake();
    },
  };
}

export const streamOpenLimitMs = 10_000;

async function readLiveStream(
  options: LiveConnectionOptions,
  state: StreamState,
  signal: AbortSignal,
  watch: ConnectionWatch,
): Promise<boolean> {
  const input: LiveFollowInput =
    state.afterSeq === undefined
      ? { previews: true }
      : { afterSeq: state.afterSeq, previews: true };

  const reading = { isConnected: false };

  state.isLocked = false;

  const stopLimit = options.startTimer(() => {
    if (!signal.aborted) {
      watch.setDisconnected(true);

      if (!signal.aborted) {
        options.onSilent();
      }
    }
  }, streamOpenLimitMs);

  try {
    const events = await options.follow(input, signal);

    for await (const event of events) {
      if (signal.aborted) {
        break;
      }

      if (event.kind === 'opened') {
        reading.isConnected = true;

        watch.setDisconnected(false);

        stopLimit();

        // resume after the head the stream opened at, so a break before the first event loses none
        state.afterSeq ??= event.headSeq;

        options.onOpened(event.feedID);
      }

      if (event.kind === 'event') {
        state.afterSeq = event.event.seq;
      }

      options.onEvent(event);
    }
  } catch (error) {
    const failure = pickSessionFailure(error);

    state.isRefused = failure === 'signed-out';
    state.isLocked = failure === 'locked';

    // the log has no event at the cursor, such as after a restore, so follow from the head
    if (error instanceof ORPCError && error.code === 'NOT_FOUND') {
      state.afterSeq = undefined;
    }
  } finally {
    stopLimit();
  }

  return reading.isConnected;
}
