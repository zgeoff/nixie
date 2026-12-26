import type { Clock } from '@heynixie/kernel';
import { pick, toSettledResult } from '@zgeoff/std';
import type { ModelEvent } from '../../types.ts';

interface Silence {
  readonly sleep: Clock['sleep'];
  readonly silentAfterMs: number;

  // Cuts the request off once its model has been silent for too long.
  readonly cut: () => void;
}

const MINUTE_MS = 60_000;

// Passes a stream's events on, and ends it as a failure of the server once none has come for a
// while. Any event starts the wait again, thinking too.
export async function* endWhenSilent(
  events: AsyncIterable<ModelEvent>,
  silence: Silence,
): AsyncGenerator<ModelEvent> {
  const iterator = events[Symbol.asyncIterator]();
  let isOver = false;

  try {
    while (!isOver) {
      const heard = new AbortController();

      const waitForSilence = async (): Promise<'silent'> => {
        await silence.sleep(silence.silentAfterMs, heard.signal);

        return 'silent';
      };

      const reading = iterator.next();

      const next = await Promise.race([reading, waitForSilence()]).finally(() => {
        heard.abort();
      });

      if (next === 'silent') {
        isOver = true;

        silence.cut();

        const spent = await readSpent(reading, silence);

        yield {
          kind: 'failed',
          error: 'server_error',
          detail: `the model sent nothing for ${String(silence.silentAfterMs / MINUTE_MS)} minutes`,
          ...spent,
        };

        return;
      }

      if (next.done === true) {
        isOver = true;

        return;
      }

      yield next.value;
    }
  } finally {
    // A silent stream still owes an event, so closing it here could wait for good.
    if (!isOver) {
      await iterator.return?.();
    }
  }
}

// A provider that was cut off says what it used within its own 5 seconds, or never.
const LAST_WORD_MS = 6000;

type Spent = Pick<Extract<ModelEvent, { kind: 'failed' }>, 'usage' | 'isFree'>;

// What the request had cost when it was cut off, from the event the stream still owed.
async function readSpent(
  reading: Promise<IteratorResult<ModelEvent>>,
  silence: Silence,
): Promise<Spent> {
  const heard = new AbortController();

  const waitForLastWord = async (): Promise<null> => {
    await silence.sleep(LAST_WORD_MS, heard.signal);

    return null;
  };

  const last = await Promise.race([toSettledResult(reading), waitForLastWord()]).finally(() => {
    heard.abort();
  });

  if (last?.status !== 'fulfilled' || last.value.done === true) {
    return {};
  }

  const event = last.value.value;

  if (event.kind === 'answer') {
    return pick(event, ['usage']);
  }

  return event.kind === 'failed' ? pick(event, ['usage', 'isFree']) : {};
}
