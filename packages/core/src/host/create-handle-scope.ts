import { describeError } from '../describe-error.ts';
import type { Closable, Scope, Shutdown } from '../types.ts';

type Closed = Pick<Shutdown, 'closed' | 'errors'>;

export interface HandleScope {
  readonly scope: Scope;
  readonly seal: () => void;
  readonly close: () => Promise<Closed>;
}

interface OpenedHandle {
  readonly name: string;
  readonly handle: Closable;
}

// Waits for every open in flight before it closes anything, so a handle that finishes opening after
// a failure still closes. Handles close in reverse order of opening, and a failing close does not
// stop the rest.
export function createHandleScope(): HandleScope {
  const abort = new AbortController();

  const opened: OpenedHandle[] = [];

  const opening = new Set<Promise<unknown>>();

  let sealed = false;
  let closing: Promise<Closed> | null = null;

  const scope: Scope = {
    open: async (name, open) => {
      if (sealed || abort.signal.aborted) {
        throw new Error(`open ${name} while start builds the plan, not after`);
      }

      const work = (async () => {
        const handle = await open(abort.signal);

        opened.push({ name, handle });

        return handle;
      })();

      opening.add(work);

      try {
        return await work;
      } finally {
        opening.delete(work);
      }
    },
  };

  return {
    scope,
    seal: () => {
      sealed = true;
    },
    close: () => {
      closing ??= (async () => {
        abort.abort();

        while (opening.size > 0) {
          await Promise.allSettled(opening);
        }

        return closeInReverse(opened);
      })();

      return closing;
    },
  };
}

async function closeInReverse(opened: readonly OpenedHandle[]): Promise<Closed> {
  const closed: string[] = [];
  const errors: string[] = [];

  for (const entry of opened.toReversed()) {
    try {
      await entry.handle.close();

      closed.push(entry.name);
    } catch (error) {
      errors.push(`${entry.name}: ${describeError(error)}`);
    }
  }

  return { closed, errors };
}
