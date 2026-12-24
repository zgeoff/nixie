import type { Log } from '@heynixie/kernel';
import { UnwordableError } from '../words/unwordable-error.ts';

interface Wording<T> {
  // The same for each try of one result or message.
  readonly key: string;

  // The operation or the message, for the log.
  readonly source: string;
  readonly word: () => Promise<T>;

  // Left out, a read that fails is tried 3 times.
  readonly maxTries?: number;

  // What stands in for words that nixie can not give.
  readonly buildUnshown: () => T;
}

export interface WordingFaults {
  readonly wordOrHold: <T>(wording: Wording<T>) => Promise<T>;
}

const MAX_TRIES = 3;

// Holds a thread for a read that fails, such as one of a busy store, since the next step may read it.
// The third failure in a row gives up, so no result or message holds a thread for good. The count is in
// memory, and a restart starts it again.
export function createWordingFaults(log: Log): WordingFaults {
  const failures = new Map<string, number>();

  return {
    wordOrHold: async (wording) => {
      try {
        const words = await wording.word();

        failures.delete(wording.key);

        return words;
      } catch (error) {
        const count = (failures.get(wording.key) ?? 0) + 1;

        // Words that can't be given never can, so a further try gives nothing.
        if (!(error instanceof UnwordableError) && count < (wording.maxTries ?? MAX_TRIES)) {
          failures.set(wording.key, count);
          throw error;
        }

        failures.delete(wording.key);

        log('tools.words_failed', { source: wording.source, error: pickErrorName(error) }, 'warn');

        return wording.buildUnshown();
      }
    },
  };
}

function pickErrorName(error: unknown): string {
  const first = error instanceof UnwordableError && error.cause !== undefined ? error.cause : error;

  // The name of its class, because the error itself may carry any words as its name.
  return first instanceof Error
    ? (Reflect.getPrototypeOf(first)?.constructor.name ?? 'Error')
    : typeof first;
}
