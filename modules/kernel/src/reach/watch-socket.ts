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
  const ended = AbortSignal.any([over.signal, plan.ended, ...callers]);

  const watch = async (): Promise<void> => {
    while (!ended.aborted) {
      await clock.sleep(RULING_STANDS_MS, ended);

      if (ended.aborted) {
        return;
      }

      const refusal = await readRefusal(plan);

      if (refusal !== null) {
        cut.abort(refusal);

        return;
      }
    }
  };

  // From before it opens, so a slow handshake takes nothing off the minute.
  void watch();

  const socket = await openOrEnd(plan, AbortSignal.any([cut.signal, ...callers]), over);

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

// A look that fails leaves nobody to say that the socket may stay, so it closes.
async function readRefusal(plan: WatchedSocket): Promise<Error | null> {
  try {
    return await plan.readRefusal();
  } catch (error) {
    return new Error('nixie could not check that the socket may stay open', { cause: error });
  }
}

async function openOrEnd(
  plan: WatchedSocket,
  signal: AbortSignal,
  over: AbortController,
): Promise<NetworkSocket> {
  try {
    return await plan.open(signal);
  } catch (error) {
    over.abort();
    throw error;
  }
}

// Ends the watch once the socket has said its last. A reader that stops early may still send, so the
// watch goes on then.
async function* endWith<T>(messages: AsyncIterable<T>, over: AbortController): AsyncIterable<T> {
  try {
    yield* messages;
  } catch (error) {
    over.abort();
    throw error;
  }

  over.abort();
}
