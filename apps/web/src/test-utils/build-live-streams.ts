import type { LiveFollowInput } from '../live/run-live-connection.ts';
import type { LiveEvent } from '../types.ts';

interface LiveStream {
  readonly input: LiveFollowInput;
  readonly push: (event: LiveEvent) => void;
  readonly fail: (error: Error) => void;
  readonly isOpen: () => boolean;
}

export interface LiveStreams {
  readonly follow: (
    input: LiveFollowInput,
    signal: AbortSignal,
  ) => Promise<AsyncIterable<LiveEvent>>;

  // every stream the client opened, oldest first
  readonly opened: LiveStream[];
  readonly countOpen: () => number;

  // the next follow calls answer with this error instead of a stream
  readonly refuseNext: (error: Error, times: number) => void;
}

// Stands in for the API's live stream: each follow opens a stream that the test pushes events into.
export function buildLiveStreams(): LiveStreams {
  const opened: LiveStream[] = [];
  const refusals: Error[] = [];

  return {
    opened,
    countOpen: () => opened.filter((stream) => stream.isOpen()).length,
    refuseNext: (error, times) => {
      refusals.push(...Array.from({ length: times }, () => error));
    },
    follow: (input, signal) => {
      const refusal = refusals.shift();

      if (refusal !== undefined) {
        return Promise.reject(refusal);
      }

      const stream = openStream(input, signal);

      opened.push(stream);

      return Promise.resolve(stream.events);
    },
  };
}

function openStream(input: LiveFollowInput, signal: AbortSignal) {
  const queue: (LiveEvent | Error)[] = [];
  const state = { isOpen: true, wake: (): void => {} };

  const close = (): void => {
    state.isOpen = false;

    state.wake();
  };

  signal.addEventListener('abort', close, { once: true });

  const events = (async function* readEvents(): AsyncGenerator<LiveEvent> {
    try {
      while (state.isOpen) {
        const next = queue.shift();

        if (next instanceof Error) {
          throw next;
        }

        if (next === undefined) {
          await new Promise<void>((resolve) => {
            state.wake = resolve;
          });
        } else {
          yield next;
        }
      }
    } finally {
      state.isOpen = false;
    }
  })();

  return {
    input,
    events,
    isOpen: () => state.isOpen,
    push: (event: LiveEvent) => {
      queue.push(event);
      state.wake();
    },
    fail: (error: Error) => {
      queue.push(error);
      state.wake();
    },
  };
}
