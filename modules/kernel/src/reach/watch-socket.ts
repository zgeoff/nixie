import type { NetworkSocket } from '../network/types.ts';
import type { Clock } from '../types.ts';
import { RULING_STANDS_MS } from './constants.ts';

export interface WatchedSocket {
  readonly open: (signal: AbortSignal) => Promise<NetworkSocket>;

  // The caller's own, or null for none.
  readonly signal: AbortSignal | null;

  // Aborts when the work ends, which ends the socket too.
  readonly ended: AbortSignal;

  // Asks the rules again, and gives why the socket must close, or null while it may stay open.
  readonly readRefusal: () => Promise<Error | null>;
}

// Opens a socket and asks the rules about it once a minute while it is open. A refusal closes it.
export async function watchSocket(clock: Clock, plan: WatchedSocket): Promise<NetworkSocket> {
  const cut = new AbortController();
  const over = new AbortController();

  const callers = plan.signal === null ? [] : [plan.signal];

  const socket = await plan.open(AbortSignal.any([cut.signal, ...callers]));

  const ended = AbortSignal.any([over.signal, plan.ended, ...callers]);

  const watch = async (): Promise<void> => {
    while (!ended.aborted) {
      await clock.sleep(RULING_STANDS_MS, ended);

      if (ended.aborted) {
        return;
      }

      const refusal = await readOptionalRefusal(plan);

      if (refusal !== null) {
        cut.abort(refusal);

        return;
      }
    }
  };

  void watch();

  return {
    send: (data) => {
      socket.send(data);
    },
    messages: endWith(socket.messages, over),
    close: () => {
      over.abort();
      socket.close();
    },
    [Symbol.asyncDispose]: async () => {
      over.abort();

      await socket[Symbol.asyncDispose]();
    },
  };
}

// A look that fails says nothing of the rules, so the socket stays until the next one.
async function readOptionalRefusal(plan: WatchedSocket): Promise<Error | null> {
  try {
    return await plan.readRefusal();
  } catch {
    return null;
  }
}

async function* endWith<T>(messages: AsyncIterable<T>, over: AbortController): AsyncIterable<T> {
  try {
    yield* messages;
  } finally {
    over.abort();
  }
}
