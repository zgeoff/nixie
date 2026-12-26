import { SESSION_IDLE_MS } from '../constants.ts';
import type { SessionRow } from '../types.ts';

// A session is live until it is revoked, or until it sits unused past the idle limit.
export function isSessionLive(
  session: Pick<SessionRow, 'revoked_at_ms' | 'last_used_at_ms'>,
  nowMs: number,
): boolean {
  return session.revoked_at_ms === null && nowMs - session.last_used_at_ms <= SESSION_IDLE_MS;
}
