import type { ReadTx } from '@heynixie/kernel';
import type { InputTimes } from '../lock/create-input-times.ts';
import { readCode } from '../state/read-code.ts';
import { readPasskey } from '../state/read-passkey.ts';
import type { DeviceScope, PasskeyRefusal, PasskeyRow, SetUp } from '../types.ts';
import { pickCodeAllowance } from './pick-code-allowance.ts';
import { readPasskeyRoom } from './read-passkey-room.ts';

type AllowedBy =
  | { readonly kind: 'host-code'; readonly codeID: string }
  | { readonly kind: 'passkey'; readonly passkeyID: string };

export type SetUpCheck =
  | {
      readonly kind: 'allowed';
      readonly live: readonly PasskeyRow[];
      readonly allowedBy: AllowedBy;
    }
  | { readonly kind: 'refused'; readonly why: PasskeyRefusal };

// Whether the session may add a passkey now, by the room for one first and then by what allows it.
export async function readSetUpCheck(
  tx: ReadTx<DeviceScope>,
  inputs: InputTimes,
  setUp: SetUp,
): Promise<SetUpCheck> {
  const room = await readPasskeyRoom(tx, inputs, setUp);

  if (room.kind === 'refused') {
    return room;
  }

  if (room.lockNumber !== setUp.lockNumber) {
    return { kind: 'refused', why: 'session-changed' };
  }

  const live = room.live;

  if (setUp.by.kind === 'passkey') {
    const passkey = await readPasskey(tx, 'passkey_id', setUp.by.passkeyID);

    return passkey?.ended_at_ms === null
      ? { kind: 'allowed', live, allowedBy: setUp.by }
      : { kind: 'refused', why: 'no-proof' };
  }

  const code =
    setUp.by.kind === 'sign-in-code'
      ? await readCode(tx, 'code_id', room.codeID)
      : await readCode(tx, 'code_digest', setUp.by.codeDigest);

  const allowance = pickCodeAllowance(code, {
    sessionID: setUp.sessionID,
    firstKind: setUp.firstKind,
    nowMs: tx.nowMs,
  });

  if (code === undefined || allowance !== 'allowed') {
    return { kind: 'refused', why: allowance === 'code-used' ? 'code-used' : 'bad-code' };
  }

  return { kind: 'allowed', live, allowedBy: { kind: 'host-code', codeID: code.code_id } };
}
