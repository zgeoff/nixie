import { describeError } from '../describe-error.ts';

export const STOPPED: unique symbol = Symbol('stopped');

export type Prepared =
  | { readonly kind: 'prepared'; readonly value: unknown }
  | { readonly kind: 'failed'; readonly reason: string };

type Prepare = (input: unknown, signal: AbortSignal) => Promise<unknown>;

// Awaits an operation's prepare outside any transaction. Stop answers at once, so a prepare that
// never settles cannot hold stop up.
export async function runPrepare(
  prepare: Prepare | undefined,
  input: unknown,
  signal: AbortSignal,
): Promise<Prepared | typeof STOPPED> {
  if (prepare === undefined) {
    return { kind: 'prepared', value: undefined };
  }

  if (signal.aborted) {
    return STOPPED;
  }

  const answered = Promise.withResolvers<Prepared | typeof STOPPED>();

  const onStop = () => {
    answered.resolve(STOPPED);
  };

  signal.addEventListener('abort', onStop, { once: true });

  void (async () => {
    try {
      answered.resolve({ kind: 'prepared', value: await prepare(input, signal) });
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
    signal.removeEventListener('abort', onStop);
  }
}
