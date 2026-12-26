import type { ContactPlace, Destination } from '../places/types.ts';
import type { ActionID } from '../types.ts';
import { attemptsOut } from './attempts-out.ts';

export interface CheckedAttempt {
  readonly actionID: ActionID;
  readonly destinations: readonly Destination[];

  // Where the attempt may go now, with each place that checkDestination allowed.
  readonly contacts: readonly ContactPlace[] | 'any';

  // Aborts when the attempt ends.
  readonly signal: AbortSignal;
}

// What an attempt may do, for a service that the attempt hands its context to. Throws for an object
// the kernel didn't make, and once the attempt has ended.
export function checkAttempt(context: object): CheckedAttempt {
  const attempt = attemptsOut.get(context);

  if (attempt === undefined) {
    throw new Error('this is not the context of a send attempt: pass on the one the attempt got');
  }

  if (attempt.signal.aborted) {
    throw new Error('the send attempt has ended');
  }

  return {
    actionID: attempt.actionID,
    destinations: attempt.destinations,
    contacts: attempt.readContacts(),
    signal: attempt.signal,
  };
}
