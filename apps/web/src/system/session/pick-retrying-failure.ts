import type { FetchStatus } from '@tanstack/react-query';
import { pickSessionFailure } from './pick-session-failure.ts';

export interface ReadState {
  readonly fetchStatus: FetchStatus;
  readonly fetchFailureCount: number;
  readonly fetchFailureReason: unknown;
}

// Why reads wait to try again, when any read fails because nixie is stopping or out of reach and
// still retries; null when none does.
export function pickRetryingFailure(reads: readonly ReadState[]): 'stopped' | 'unreachable' | null {
  for (const read of reads) {
    if (read.fetchStatus === 'idle' || read.fetchFailureCount === 0) {
      continue;
    }

    const failure = pickSessionFailure(read.fetchFailureReason);

    if (failure === 'stopped' || failure === 'unreachable') {
      return failure;
    }
  }

  return null;
}
