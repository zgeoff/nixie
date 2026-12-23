import type { AnyOperation } from '../types.ts';
import { defaultTries } from './constants.ts';
import { SendFaultError } from './send-fault-error.ts';

// How many attempts the send gets in all.
export function resolveTries(
  send: Pick<NonNullable<AnyOperation['send']>, 'tries'>,
  intent: unknown,
): number {
  if (send.tries === undefined) {
    return defaultTries;
  }

  try {
    const tries = send.tries(intent);

    if (Number.isNaN(tries)) {
      throw new TypeError('it gave no number');
    }

    return tries;
  } catch (error) {
    throw new SendFaultError("the send's tries", error);
  }
}
