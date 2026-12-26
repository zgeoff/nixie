import { isRecord } from '@zgeoff/std';
import type { BackOff } from './types.ts';

// How long a worker waits after this many failures in a row, the latest with this error: its back-off,
// or the longer time that the error carries from the service.
export function pickFailureWaitMs(backOff: BackOff, failures: number, error: unknown): number {
  const doubledMs = Math.min(backOff.first * 2 ** (failures - 1), backOff.longest);

  return Math.max(doubledMs, pickNamedMs(error));
}

// A service can name a wait of years, which would leave the worker asleep past any mend.
const LONGEST_NAMED_MS = 24 * 60 * 60 * 1000;

function pickNamedMs(error: unknown): number {
  const named = isRecord(error) ? error['retryAfterMs'] : null;

  return typeof named === 'number' && named > 0 ? Math.min(named, LONGEST_NAMED_MS) : 0;
}
