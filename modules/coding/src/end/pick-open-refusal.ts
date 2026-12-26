import type { CodingRefusal } from '../refusals/coding-refusal.ts';
import type { SessionRow } from '../types.ts';

// Why a session isn't over yet, or null when it is.
export function pickOpenRefusal(
  session: Pick<SessionRow, 'is_followed' | 'state'> | null,
): CodingRefusal | null {
  if (session === null) {
    return { kind: 'unknown-session' };
  }

  if (session.is_followed === 1) {
    return { kind: 'still-followed' };
  }

  return session.state === 'starting' ? { kind: 'still-starting' } : null;
}
