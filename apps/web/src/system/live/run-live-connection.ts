import { ORPCError } from '@orpc/client';
import type { LiveEvent } from '../types.ts';
import type { StartTimer } from '../utils/start-platform-timer.ts';
import { pickReconnectDelay } from './pick-reconnect-delay.ts';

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

  // runs on each `opened` event, a reconnect included
  readonly onOpened: () => void;
  readonly onEvent: (event: LiveEvent) => void;

  // runs after each attempt, with the failures in a row so far
  readonly onAttempt: (failures: number) => void;

  // runs once when the API refuses the session; the connection then stops for good
  readonly onRefused: () => void;

  // calls back when a dead connection may hide behind a live one, such as when a phone wakes
  readonly subscribeToWake: SubscribeToWake;
}

interface StreamState {
  afterSeq: number | undefined;
  failures: number;
  isRefused: boolean;
}

// Follows the stream until the signal aborts, and opens it again after a break from the last
// event it delivered, so a reconnect misses no event and repeats none. Previews are never replayed.
export async function runLiveConnection(options: LiveConnectionOptions): Promise<void> {
  const state: StreamState = { afterSeq: undefined, failures: 0, isRefused: false };

  while (!options.signal.aborted && !state.isRefused) {
    const wake = startWakeWatch(options.signal, options.subscribeToWake);

    const connected = await readLiveStream(options, state, wake.signal);

    if (state.isRefused) {
      wake.stop();
      options.onRefused();

      return;
    }

    if (wake.signal.aborted) {
      wake.stop();
      continue;
    }

    state.failures = connected ? 0 : state.failures + 1;

    options.onAttempt(state.failures);

    await waitForDelay(pickReconnectDelay(state.failures), options.startTimer, wake.signal);

    wake.stop();
  }
}

interface WakeWatch {
  readonly signal: AbortSignal;
  readonly stop: () => void;
}

// A wake or the outer abort ends the attempt, so the loop follows again at once.
function startWakeWatch(outer: AbortSignal, subscribeToWake: SubscribeToWake): WakeWatch {
  const controller = new AbortController();

  const stopOnAbort = (): void => {
    controller.abort();
  };

  const stopWake = subscribeToWake(stopOnAbort);

  outer.addEventListener('abort', stopOnAbort, { once: true });

  return {
    signal: controller.signal,
    stop: () => {
      outer.removeEventListener('abort', stopOnAbort);

      stopWake();
    },
  };
}

async function readLiveStream(
  options: LiveConnectionOptions,
  state: StreamState,
  signal: AbortSignal,
): Promise<boolean> {
  const input: LiveFollowInput =
    state.afterSeq === undefined
      ? { previews: true }
      : { afterSeq: state.afterSeq, previews: true };

  const reading = { isConnected: false };

  try {
    const events = await options.follow(input, signal);

    for await (const event of events) {
      if (signal.aborted) {
        break;
      }

      if (event.kind === 'opened') {
        reading.isConnected = true;

        // resume after the head the stream opened at, so a break before the first event loses none
        state.afterSeq ??= event.headSeq;

        options.onOpened();
      }

      if (event.kind === 'event') {
        state.afterSeq = event.event.seq;
      }

      options.onEvent(event);
    }
  } catch (error) {
    state.isRefused = error instanceof ORPCError && error.code === 'UNAUTHORIZED';

    // the log has no event at the cursor, such as after a restore, so follow from the head
    if (error instanceof ORPCError && error.code === 'NOT_FOUND') {
      state.afterSeq = undefined;
    }
  }

  return reading.isConnected;
}

async function waitForDelay(
  milliseconds: number,
  startTimer: StartTimer,
  signal: AbortSignal,
): Promise<void> {
  if (signal.aborted) {
    return;
  }

  await new Promise<void>((resolve) => {
    const stop = startTimer(resolve, milliseconds);

    signal.addEventListener(
      'abort',
      () => {
        stop();
        resolve();
      },
      { once: true },
    );
  });
}
