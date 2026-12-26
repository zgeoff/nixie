import { match } from 'ts-pattern';
import { ActionFailureError } from '../act/action-failure-error.ts';
import { SendEndingError } from '../act/send-ending-error.ts';
import { pickSessionFailure } from './pick-session-failure.ts';

const waitingTries = 20;

// Whether a read tries again after a failure. A stopping or restarting nixie gets many tries, a
// refused session or a locked browser none, and a fault one more. An answered action ends the same way each time, and
// a read that ended as a send would send again, so neither retries.
export function shouldRetryQuery(failureCount: number, error: unknown): boolean {
  if (error instanceof ActionFailureError || error instanceof SendEndingError) {
    return false;
  }

  return match(pickSessionFailure(error))
    .with('signed-out', 'locked', () => false)
    .with('stopped', 'unreachable', () => failureCount < waitingTries)
    .with('failed', () => failureCount < 1)
    .exhaustive();
}
