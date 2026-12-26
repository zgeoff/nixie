import type { ReadTx } from '@heynixie/kernel';
import type { InputTimes } from '../lock/create-input-times.ts';
import type { DeviceScope, SessionRow } from '../types.ts';
import { isSessionLive } from './is-session-live.ts';
import { readSession } from './read-session.ts';

export type SessionStanding =
  | { readonly kind: 'ended' | 'locked' }

  // locksAtMs is null when it never locks itself.
  | {
      readonly kind: 'open';
      readonly locksAtMs: number | null;
      readonly session: SessionRow;
    };

// Whether a session is over, locked or open now.
export async function readSessionStanding(
  tx: ReadTx<DeviceScope>,
  inputs: InputTimes,
  sessionID: string,
): Promise<SessionStanding> {
  const session = await readSession(tx, 'session_id', sessionID);

  if (session === undefined || !isSessionLive(session, tx.nowMs)) {
    return { kind: 'ended' };
  }

  const lock = inputs.getLock(session, tx.nowMs);

  return lock.by === 'open'
    ? { kind: 'open', locksAtMs: lock.locksAtMs, session }
    : { kind: 'locked' };
}
