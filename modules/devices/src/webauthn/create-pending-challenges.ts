import { CHALLENGE_LIFETIME_MS, MAX_SESSION_CHALLENGES } from '../constants.ts';

interface Pending<Asked> {
  readonly sessionID: string;
  readonly asked: Asked;
  readonly askedAtMs: number;
}

type TakenChallenge<Asked> =
  | { readonly kind: 'taken'; readonly asked: Asked }
  | { readonly kind: 'unknown' | 'lapsed' };

export interface PendingChallenges<Asked> {
  readonly add: (challenge: string, sessionID: string, asked: Asked) => void;

  // One try uses a challenge up, whatever comes of it. Another session's try leaves it alone.
  readonly take: (challenge: string, sessionID: string) => TakenChallenge<Asked>;
  readonly endSession: (sessionID: string) => void;
  readonly clear: () => void;
}

// The challenges that wait for a browser's answer. They live in memory, so a restart ends each one,
// and the page asks again.
export function createPendingChallenges<Asked>(now: () => number): PendingChallenges<Asked> {
  const pending = new Map<string, Pending<Asked>>();

  const isLapsed = (entry: Pending<Asked>): boolean =>
    now() - entry.askedAtMs >= CHALLENGE_LIFETIME_MS;

  return {
    add: (challenge, sessionID, asked) => {
      for (const [other, entry] of pending) {
        if (isLapsed(entry)) {
          pending.delete(other);
        }
      }

      // the map keeps them in the order they were asked for
      const own = [...pending].filter(([, entry]) => entry.sessionID === sessionID);

      for (const [oldest] of own.slice(0, Math.max(0, own.length + 1 - MAX_SESSION_CHALLENGES))) {
        pending.delete(oldest);
      }

      pending.set(challenge, { sessionID, asked, askedAtMs: now() });
    },
    take: (challenge, sessionID) => {
      const entry = pending.get(challenge);

      if (entry?.sessionID !== sessionID) {
        return { kind: 'unknown' };
      }

      pending.delete(challenge);

      return isLapsed(entry) ? { kind: 'lapsed' } : { kind: 'taken', asked: entry.asked };
    },
    endSession: (sessionID) => {
      for (const [challenge, entry] of pending) {
        if (entry.sessionID === sessionID) {
          pending.delete(challenge);
        }
      }
    },
    clear: () => {
      pending.clear();
    },
  };
}
