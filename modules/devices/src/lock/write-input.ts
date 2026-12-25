import type { WriteTx } from '@heynixie/kernel';
import { INPUT_STORED_EVERY_MS, SESSION_SUBJECT_TYPE } from '../constants.ts';
import { isSessionLive } from '../state/is-session-live.ts';
import { readSession } from '../state/read-session.ts';
import type { DeviceScope } from '../types.ts';
import type { InputTimes } from './create-input-times.ts';

interface GivenInput {
  readonly sessionID: string;

  // The lock the page knew as you touched it.
  readonly lockNumber: number;
}

// Takes an input that came before the deadline of the lock it names, and returns when the browser now
// locks itself. Null for an input that is late or names an older lock, which changes nothing.
export async function writeInput(
  tx: WriteTx<DeviceScope>,
  inputs: InputTimes,
  given: GivenInput,
): Promise<{ readonly locksAtMs: number | null } | null> {
  const session = await readSession(tx, 'session_id', given.sessionID);

  if (session === undefined || !isSessionLive(session, tx.nowMs)) {
    return null;
  }

  const lock = inputs.getLock(session, tx.nowMs);

  if (lock.by !== 'open' || lock.lockNumber !== given.lockNumber) {
    return null;
  }

  if (lock.afterMinutes === null) {
    return { locksAtMs: null };
  }

  if (tx.nowMs - session.last_input_at_ms >= INPUT_STORED_EVERY_MS) {
    await tx.append({
      kind: 'devices.input-seen',
      subject: { type: SESSION_SUBJECT_TYPE, id: session.session_id },
      copies: [],
      payload: { atMs: tx.nowMs },
    });
  }

  tx.afterCommit(() => {
    inputs.add(session.session_id, { lockNumber: lock.lockNumber, atMs: tx.nowMs });
  });

  return { locksAtMs: tx.nowMs + lock.afterMinutes * 60_000 };
}
