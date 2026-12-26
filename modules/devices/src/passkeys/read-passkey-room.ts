import type { ReadTx } from '@heynixie/kernel';
import { MAX_PASSKEYS } from '../constants.ts';
import type { InputTimes } from '../lock/create-input-times.ts';
import { isSessionLive } from '../state/is-session-live.ts';
import { readLivePasskeys } from '../state/read-live-passkeys.ts';
import { readSession } from '../state/read-session.ts';
import type { DeviceScope, PasskeyRefusal, PasskeyRow, SetUp } from '../types.ts';

export type PasskeyRoom =
  | {
      readonly kind: 'free';
      readonly live: readonly PasskeyRow[];

      // The code that signed the session in.
      readonly codeID: string;
      readonly lockNumber: number;
    }
  | { readonly kind: 'refused'; readonly why: PasskeyRefusal };

// Whether one more passkey fits, before anything that allows it is asked or used up.
export async function readPasskeyRoom(
  tx: ReadTx<DeviceScope>,
  inputs: InputTimes,
  setUp: Omit<SetUp, 'by' | 'lockNumber'>,
): Promise<PasskeyRoom> {
  const session = await readSession(tx, 'session_id', setUp.sessionID);

  if (
    session === undefined ||
    !isSessionLive(session, tx.nowMs) ||
    inputs.getLock(session, tx.nowMs).by !== 'open' ||
    session.session_kind !== setUp.firstKind
  ) {
    return { kind: 'refused', why: 'session-changed' };
  }

  const live = await readLivePasskeys(tx);

  if (!setUp.endsOthers && live.some((passkey) => passkey.origin !== setUp.origin)) {
    return { kind: 'refused', why: 'other-address' };
  }

  if (!setUp.endsOthers && live.length >= MAX_PASSKEYS) {
    return { kind: 'refused', why: 'too-many' };
  }

  return { kind: 'free', live, codeID: session.code_id, lockNumber: session.lock_number };
}
