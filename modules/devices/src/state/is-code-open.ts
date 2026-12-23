import type { CodeRow } from '../types.ts';

// Whether a code still signs a device in: unused, not ended, and within its 15 minutes.
export function isCodeOpen(
  code: Pick<CodeRow, 'ended_at_ms' | 'expires_at_ms' | 'used_by'>,
  nowMs: number,
): boolean {
  return code.used_by === null && code.ended_at_ms === null && code.expires_at_ms > nowMs;
}
