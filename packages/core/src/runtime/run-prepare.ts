import { describeError } from '../describe-error.ts';
import type { CallContext, PrepareScope, ReadTx } from '../types.ts';

export const STOPPED: unique symbol = Symbol('stopped');

export type Prepared =
  | { readonly kind: 'prepared'; readonly value: unknown }
  | { readonly kind: 'failed'; readonly reason: string };

type Prepare = (input: unknown, signal: AbortSignal, scope: PrepareScope) => Promise<unknown>;

// What a prepare may reach beyond its input: reads as the call's actor, and the call's context.
export interface PrepareAccess {
  readonly read: <T>(work: (tx: ReadTx) => T) => T;
  readonly context: CallContext;
}

// Awaits an operation's prepare outside any transaction. Stop answers at once, so a prepare that
// never settles cannot hold stop up.
export async function runPrepare(
  prepare: Prepare | undefined,
  input: unknown,
  signal: AbortSignal,
  access: PrepareAccess,
): Promise<Prepared | typeof STOPPED> {
  if (prepare === undefined) {
    return { kind: 'prepared', value: undefined };
  }

  if (signal.aborted) {
    return STOPPED;
  }

  const answered = Promise.withResolvers<Prepared | typeof STOPPED>();
  const state = { hasEnded: false };

  const scope: PrepareScope = Object.freeze({
    read: <T>(work: (tx: ReadTx) => T): T => {
      if (state.hasEnded) {
        throw new Error('read the store only while prepare runs');
      }

      return access.read(work);
    },
    context: access.context,
  });

  const onStop = () => {
    answered.resolve(STOPPED);
  };

  signal.addEventListener('abort', onStop, { once: true });

  void (async () => {
    try {
      answered.resolve({ kind: 'prepared', value: await prepare(input, signal, scope) });
    } catch (error) {
      answered.resolve({
        kind: 'failed',
        reason: `the preparation failed: ${describeError(error)}`,
      });
    }
  })();

  try {
    return await answered.promise;
  } finally {
    state.hasEnded = true;

    signal.removeEventListener('abort', onStop);
  }
}
