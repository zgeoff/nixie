import type { ContractClient, LiveTopic, LogRecord } from '@heynixie/contract';
import { ORPCError, isDefinedError } from '@orpc/client';
import { ignoreRejection } from '@zgeoff/std';
import { pickReconnectDelay } from '../conversation/pick-reconnect-delay';
import type { ReadonlyDeep } from '../types';
import type { StartTimer } from '../utils/start-platform-timer';

export interface LiveConnectionOptions {
  readonly client: ContractClient;

  // the thread whose records the stream carries; none opens a stream of topics only
  readonly thread: string | undefined;
  readonly afterSequence: number | undefined;

  readonly signal: AbortSignal;
  readonly startTimer: StartTimer;

  // runs on each `opened` event
  readonly onOpened: () => void;
  readonly onRecord: (record: ReadonlyDeep<LogRecord>) => void;
  readonly onActivity: (text: string | null) => void;
  readonly onChanged: (topics: readonly LiveTopic[]) => void;

  // runs after each attempt, with the failures in a row so far
  readonly onAttempt: (failures: number) => void;
}

// Follows the stream until the signal aborts, and opens it again after a break from the last
// record it delivered, so a reconnect misses no record and repeats none.
export async function runLiveConnection(options: LiveConnectionOptions): Promise<void> {
  const state = { after: options.afterSequence, failures: 0 };

  while (!options.signal.aborted) {
    const wake = startWakeWatch(options.signal, options.thread !== undefined);

    const connected = await readLiveStream(options, state, wake.signal);

    options.onActivity(null);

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

// A phone that slept can hold a dead connection that no error reports, so a page that becomes
// visible again, or a browser that comes back online, follows again at once.
// A thread also reconnects on hide to release its activity subscription.
function startWakeWatch(outer: AbortSignal, hasThread: boolean): WakeWatch {
  const controller = new AbortController();

  const stop = (): void => {
    outer.removeEventListener('abort', stopOnAbort);
    globalThis.removeEventListener('online', stopOnWake);
    globalThis.document.removeEventListener('visibilitychange', stopOnVisibility);
  };

  const stopOnAbort = (): void => {
    controller.abort();
  };

  const stopOnWake = (): void => {
    if (globalThis.document.visibilityState === 'visible') {
      controller.abort();
    }
  };

  const stopOnVisibility = hasThread ? stopOnAbort : stopOnWake;

  outer.addEventListener('abort', stopOnAbort, { once: true });
  globalThis.addEventListener('online', stopOnWake);
  globalThis.document.addEventListener('visibilitychange', stopOnVisibility);

  return { signal: controller.signal, stop };
}

interface StreamState {
  after: number | undefined;
}

async function readLiveStream(
  options: LiveConnectionOptions,
  state: StreamState,
  signal: AbortSignal,
): Promise<boolean> {
  const events = await tryStartLiveStream(options, state.after, signal);

  if (events === undefined) {
    return false;
  }

  // The iterator stops a read in flight when it returns, even where an abort does not reach the
  // response body.
  signal.addEventListener(
    'abort',
    () => {
      ignoreRejection(events.return(undefined), 'the read loop below reports how the stream ended');
    },
    { once: true },
  );

  const reading = { isConnected: false };

  try {
    if (signal.aborted) {
      await events.return(undefined);

      return false;
    }

    for await (const event of events) {
      if (signal.aborted) {
        break;
      }

      if (event.kind === 'opened') {
        reading.isConnected = true;

        options.onOpened();
      }

      if (event.kind === 'record') {
        state.after = event.record.sequence;

        options.onRecord(event.record);
      }

      if (event.kind === 'changed') {
        options.onChanged(event.topics);
      }

      if (event.kind === 'activity' && event.thread === options.thread) {
        options.onActivity(event.text);
      }
    }
  } catch (error) {
    return reading.isConnected && !isDefinedError(error);
  }

  return reading.isConnected;
}

type LiveEvents = Awaited<ReturnType<ContractClient['live']['follow']>>;

async function tryStartLiveStream(
  options: LiveConnectionOptions,
  afterSequence: number | undefined,
  signal: AbortSignal,
): Promise<LiveEvents | undefined> {
  const input =
    options.thread === undefined || afterSequence === undefined
      ? {}
      : { afterSequence, clipPayloads: true, thread: options.thread };

  try {
    if (input.thread !== undefined && globalThis.document.visibilityState === 'visible') {
      try {
        return await options.client.live.follow({ ...input, activity: true }, { signal });
      } catch (error) {
        // A page served ahead of the API can reach an older server that rejects unknown fields.
        if (!(error instanceof ORPCError) || error.code !== 'BAD_REQUEST' || signal.aborted) {
          return undefined;
        }
      }
    }

    return await options.client.live.follow(input, { signal });
  } catch {
    return undefined;
  }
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
