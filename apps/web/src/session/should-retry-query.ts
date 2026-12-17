import { match } from 'ts-pattern';
import { pickSessionFailure } from './pick-session-failure.ts';

const waitingTries = 20;

// Whether a read tries again after a failure. A stopping or restarting nixie gets many tries, since
// it comes back by itself; a refused session gets none, since only enrolling again helps; a fault
// gets one more try.
export function shouldRetryQuery(failureCount: number, error: unknown): boolean {
  return match(pickSessionFailure(error))
    .with('signed-out', () => false)
    .with('stopped', 'unreachable', () => failureCount < waitingTries)
    .with('failed', () => failureCount < 1)
    .exhaustive();
}
