import type { SendRow } from './types.ts';

// The attempts that count toward the retry schedule. An attempt that asked the user never counts, so
// a service that asks again and again, such as a shop that sends a new code, can't use up the tries.
export function countScheduledTries(row: Pick<SendRow, 'attempts' | 'asked_count'>): number {
  return row.attempts - row.asked_count;
}
