import type { SessionRow } from '../types.ts';
import { getLock } from './get-lock.ts';
import type { Lock, LockFacts } from './get-lock.ts';

interface SeenInput {
  readonly lockNumber: number;
  readonly atMs: number;
}

export interface InputTimes {
  readonly getLock: (session: LockFacts & Pick<SessionRow, 'session_id'>, nowMs: number) => Lock;
  readonly add: (sessionID: string, input: SeenInput) => void;
  readonly endSession: (sessionID: string) => void;
  readonly clear: () => void;
}

// When each browser was last touched, to the millisecond. It lives in memory, and the store holds a
// time at most a minute older, so a restart can lock a browser early and never late. It also keeps
// which idle locks fell, so a clock that is set back opens none of them.
export function createInputTimes(): InputTimes {
  const seen = new Map<string, SeenInput>();

  // the number of the last idle lock of each session
  const fallen = new Map<string, number>();

  return {
    getLock: (session, nowMs) => {
      const input = seen.get(session.session_id);
      const seenAtMs = input?.lockNumber === session.lock_number ? input.atMs : null;
      const lock = getLock(session, seenAtMs, nowMs);

      if (lock.by === 'open' && fallen.get(session.session_id) === lock.lockNumber) {
        return { ...lock, by: 'idle', locksAtMs: null };
      }

      if (lock.by === 'idle') {
        fallen.set(session.session_id, lock.lockNumber);
      }

      return lock;
    },
    add: (sessionID, input) => {
      seen.set(sessionID, input);
    },
    endSession: (sessionID) => {
      seen.delete(sessionID);
      fallen.delete(sessionID);
    },
    clear: () => {
      seen.clear();
      fallen.clear();
    },
  };
}
