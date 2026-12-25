import type { WriteTx } from '@heynixie/kernel';
import { SESSION_SUBJECT_TYPE } from '../constants.ts';
import { isSessionLive } from '../state/is-session-live.ts';
import { readPasskey } from '../state/read-passkey.ts';
import { readSession } from '../state/read-session.ts';
import type { DeviceScope, UnlockEnd } from '../types.ts';
import type { InputTimes } from './create-input-times.ts';
import { toLockView } from './to-lock-view.ts';

interface Unlocking {
  readonly sessionID: string;

  // The lock that the tap was asked for.
  readonly lockNumber: number;
  readonly passkeyID: string;
}

// Opens the lock that the tap was for. A lock pressed since then stays.
export async function writeUnlock(
  tx: WriteTx<DeviceScope>,
  inputs: InputTimes,
  unlocking: Unlocking,
): Promise<UnlockEnd> {
  const session = await readSession(tx, 'session_id', unlocking.sessionID);
  const passkey = await readPasskey(tx, 'passkey_id', unlocking.passkeyID);

  if (session === undefined || !isSessionLive(session, tx.nowMs) || passkey?.ended_at_ms !== null) {
    return { kind: 'refused', why: 'no-proof' };
  }

  const lock = inputs.getLock(session, tx.nowMs);

  if (lock.lockNumber !== unlocking.lockNumber) {
    return { kind: 'refused', why: 'newer-lock', lock: toLockView(lock, tx.nowMs) };
  }

  if (lock.by === 'open') {
    return { kind: 'open', lock: toLockView(lock, tx.nowMs) };
  }

  await tx.append({
    kind: 'devices.unlocked',
    subject: { type: SESSION_SUBJECT_TYPE, id: session.session_id },
    copies: [],
    payload: { passkeyID: passkey.passkey_id },
  });

  const opened = await readSession(tx, 'session_id', session.session_id);

  return opened === undefined
    ? { kind: 'refused', why: 'no-proof' }
    : { kind: 'open', lock: toLockView(inputs.getLock(opened, tx.nowMs), tx.nowMs) };
}
