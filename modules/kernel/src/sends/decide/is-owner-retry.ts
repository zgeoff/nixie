import type { SendRow } from '../types.ts';

// Whether the user chose "Send it again" since the latest attempt, which lets one attempt go.
export function isOwnerRetry(
  row: Pick<SendRow, 'last_attempt_at_ms' | 'owner_retry_at_ms'>,
): boolean {
  return (
    row.owner_retry_at_ms !== null &&
    (row.last_attempt_at_ms === null || row.owner_retry_at_ms >= row.last_attempt_at_ms)
  );
}
