import type { CodeRow } from '../types.ts';

// Whether a code still signs a device in: it signed none in and added no passkey, it has not ended,
// and it is within its 15 minutes.
export function isCodeOpen(
  code: Pick<CodeRow, 'ended_at_ms' | 'expires_at_ms' | 'passkey_id' | 'used_by'>,
  nowMs: number,
): boolean {
  return (
    code.used_by === null &&
    code.passkey_id === null &&
    code.ended_at_ms === null &&
    code.expires_at_ms > nowMs
  );
}
