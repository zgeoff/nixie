import type { KeyHold } from './types.ts';
import { waitForTurn } from './wait-for-turn.ts';

// A caller that gives up stops waiting at once, and the turns after it still wait for those before.
export async function runInTurn<T>(
  hold: KeyHold,
  work: () => Promise<T>,
  signal?: AbortSignal,
): Promise<T> {
  const before = hold.turn;
  const ended = Promise.withResolvers<unknown>();

  hold.turn = ended.promise;

  try {
    await waitForTurn(before, signal);

    return await work();
  } finally {
    ended.resolve(before);
  }
}
