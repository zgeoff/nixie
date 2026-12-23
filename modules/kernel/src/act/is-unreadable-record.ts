import { UnreadableEventError, isDamagedRecord } from '@heynixie/events';

// Whether a read failed because of what one event holds. A failure of the store is not.
export function isUnreadableRecord(error: unknown): boolean {
  return isDamagedRecord(error) || error instanceof UnreadableEventError;
}
