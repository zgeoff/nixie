import type { Line, LineEnd, Speech } from './types.ts';

export interface FakeTranscript {
  id: string;
  from: string;
  said: string[];
  end: LineEnd;
}

export interface FakeLine {
  id: string;
  done: Promise<FakeTranscript>;
}

export type FakeSpeech = Speech & {
  // each program stands in for one turn of the model on the call
  ring: (from: string, programs: string[]) => FakeLine;
  dialed: string[];
};

export function openFakeSpeech(signal?: AbortSignal): Promise<FakeSpeech> {
  signal?.throwIfAborted();

  return Promise.resolve(createFakeSpeech());
}

// The same fake, ready at once, for a bundle that hands it to start to close.
export function createFakeSpeech(): FakeSpeech {
  const live = new Map<string, (end: LineEnd) => void>();

  const dialed: string[] = [];

  const state: { onLine: ((line: Line) => void) | undefined; closed: boolean; count: number } = {
    onLine: undefined,
    closed: false,
    count: 0,
  };

  const ring = (from: string, programs: string[]): FakeLine => {
    const onLine = state.onLine;

    if (onLine === undefined || state.closed) {
      throw new Error('fake speech is not answering');
    }

    state.count += 1;

    const id = `line-${state.count}`;
    const queue = [...programs];
    const said: string[] = [];
    const ending: { end: LineEnd | undefined } = { end: undefined };
    const transcript = Promise.withResolvers<FakeTranscript>();

    const finish = (end: LineEnd) => {
      if (ending.end !== undefined) {
        return;
      }

      ending.end = end;

      live.delete(id);
      transcript.resolve({ id, from, said, end });
    };

    live.set(id, finish);

    onLine({
      id,
      next: () => {
        if (ending.end !== undefined) {
          return Promise.resolve(undefined);
        }

        const code = queue.shift();

        if (code === undefined) {
          finish('caller');
        }

        return Promise.resolve(code);
      },
      say: (text) => {
        if (ending.end === undefined) {
          said.push(text);
        }
      },
      ended: () => ending.end,
    });

    return { id, done: transcript.promise };
  };

  return {
    answer: (handler) => {
      state.onLine = handler;

      return {
        close: () => {
          state.onLine = undefined;
        },
      };
    },
    hangUp: (lineID, end) => {
      if (state.closed) {
        return Promise.reject(new Error('fake speech is closed'));
      }

      const finish = live.get(lineID);

      finish?.(end);

      return Promise.resolve(finish !== undefined);
    },
    dial: (to) => {
      if (state.closed) {
        return Promise.reject(new Error('fake speech is closed'));
      }

      dialed.push(to);

      return Promise.resolve(`out-${dialed.length}`);
    },
    close: () => {
      state.closed = true;

      for (const finish of live.values()) {
        finish('stopped');
      }

      return Promise.resolve();
    },
    ring,
    dialed,
  };
}
