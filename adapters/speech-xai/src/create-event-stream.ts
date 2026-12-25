export interface EventStream<T> {
  readonly put: (event: T) => void;

  // What was put before is still read. With a reason, the reader then throws it.
  readonly end: (reason: Error | null) => void;
  readonly events: AsyncIterable<T>;
}

interface StreamState {
  ending: { readonly reason: Error | null } | null;
  wake: () => void;
}

// Events that one side puts at any time, for one reader.
export function createEventStream<T>(): EventStream<T> {
  const waiting: T[] = [];

  const state: StreamState = {
    ending: null,
    wake: () => {},
  };

  return {
    put: (event) => {
      if (state.ending === null) {
        waiting.push(event);
        state.wake();
      }
    },
    end: (reason) => {
      state.ending ??= { reason };

      state.wake();
    },
    events: readEvents(waiting, state),
  };
}

async function* readEvents<T>(waiting: T[], state: StreamState): AsyncGenerator<T> {
  while (true) {
    const next = waiting.shift();

    if (next !== undefined) {
      yield next;
    } else if (state.ending === null) {
      await new Promise<void>((resolve) => {
        state.wake = resolve;
      });
    } else if (state.ending.reason === null) {
      return;
    } else {
      throw state.ending.reason;
    }
  }
}
