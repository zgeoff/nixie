import type { WriteTx } from '@heynixie/kernel';
import { PASSKEY_SUBJECT_TYPE } from '../constants.ts';
import { isSessionLive } from '../state/is-session-live.ts';
import { readPasskey } from '../state/read-passkey.ts';
import { readSession } from '../state/read-session.ts';
import type { DeviceScope } from '../types.ts';

interface PasskeyUse {
  readonly sessionID: string;
  readonly passkeyID: string;

  // The authenticator's own count, as its response gave it.
  readonly counter: number;
}

// Keeps a tap's count, and answers whether it did. It keeps none for a session or a passkey that ended
// since the check began, or for a count that another tap has passed.
export async function writePasskeyUse(tx: WriteTx<DeviceScope>, use: PasskeyUse): Promise<boolean> {
  const session = await readSession(tx, 'session_id', use.sessionID);
  const passkey = await readPasskey(tx, 'passkey_id', use.passkeyID);

  if (
    session === undefined ||
    !isSessionLive(session, tx.nowMs) ||
    passkey === undefined ||
    passkey.ended_at_ms !== null ||
    !isCountNew(passkey.counter, use.counter)
  ) {
    return false;
  }

  await tx.append({
    kind: 'devices.passkey-used',
    subject: { type: PASSKEY_SUBJECT_TYPE, id: passkey.passkey_id },
    copies: [],
    payload: { counter: use.counter },
  });

  return true;
}

// An authenticator that keeps no count always says zero.
function isCountNew(stored: number, given: number): boolean {
  return given > stored || (given === 0 && stored === 0);
}
