import type { SessionRow } from '../types.ts';
import type { CodingRefusal } from './coding-refusal.ts';

// Why a call that needs a followed session can't use this one, or null when it can.
export function pickFollowedRefusal(
  session: Pick<SessionRow, 'is_followed' | 'state'> | null,
): CodingRefusal | null {
  if (session === null) {
    return { kind: 'unknown-session' };
  }

  if (session.is_followed === 1) {
    return null;
  }

  if (session.state === 'starting') {
    return { kind: 'still-starting' };
  }

  return session.state === 'ended' ? { kind: 'has-ended' } : { kind: 'not-followed' };
}
