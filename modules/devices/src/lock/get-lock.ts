import { INPUT_STORED_EVERY_MS } from '../constants.ts';
import type { LockedBy, SessionRow } from '../types.ts';

export interface Lock {
  readonly by: LockedBy;

  // Goes up by one at each lock you press, each unlock and each change of the idle time.
  readonly lockNumber: number;
  readonly afterMinutes: number | null;

  // When it locks itself, or null while it is locked or never does.
  readonly locksAtMs: number | null;
}

export type LockFacts = Pick<
  SessionRow,
  'auto_lock_minutes' | 'last_input_at_ms' | 'lock_number' | 'locked_at_ms'
>;

// How the lock of a session stands now. An idle lock falls as its time passes, with no write.
// seenAtMs is a later input than the stored one, or null when none came.
export function getLock(session: LockFacts, seenAtMs: number | null, nowMs: number): Lock {
  const afterMinutes = session.auto_lock_minutes;
  const base = { lockNumber: session.lock_number, afterMinutes, locksAtMs: null };

  if (session.locked_at_ms !== null) {
    return { ...base, by: 'by-user' };
  }

  if (afterMinutes === null) {
    return { ...base, by: 'open' };
  }

  const inputAtMs = Math.max(session.last_input_at_ms, seenAtMs ?? 0);
  const locksAtMs = inputAtMs + afterMinutes * 60_000;

  // A clock that was set back says nothing of how long ago the input came, so the browser counts as
  // locked. Clocks are corrected by less than this all the time.
  const isUntimed = inputAtMs - nowMs > INPUT_STORED_EVERY_MS;

  return isUntimed || nowMs >= locksAtMs
    ? { ...base, by: 'idle' }
    : { ...base, by: 'open', locksAtMs };
}
