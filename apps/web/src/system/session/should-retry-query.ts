import { match } from 'ts-pattern';
import { ActionFailureError } from '../act/action-failure-error.ts';
import { pickSessionFailure } from './pick-session-failure.ts';

const waitingTries = 20;

// Whether a read tries again after a failure. A stopping or restarting nixie gets many tries, a
// refused session none, and a fault one more. An action nixie answered, refused or out of this
// session's reach, ends the same way each time, so it never retries.
export function shouldRetryQuery(failureCount: number, error: unknown): boolean {
  if (error instanceof ActionFailureError) {
    return false;
  }

  return match(pickSessionFailure(error))
    .with('signed-out', () => false)
    .with('stopped', 'unreachable', () => failureCount < waitingTries)
    .with('failed', () => failureCount < 1)
    .exhaustive();
}
