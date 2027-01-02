import type { WriteTx } from '@heynixie/kernel';
import { CALL_KINDS, CALL_SUBJECT_TYPE } from '../constants.ts';
import type { CallsScope, SpeechAccount } from '../types.ts';

export async function writeSpeechChoice(
  tx: WriteTx<CallsScope>,
  callID: string,
  account: Pick<SpeechAccount, 'connectionID' | 'grantID' | 'origin' | 'provider'>,
) {
  await tx.append({
    kind: CALL_KINDS.bound,
    subject: { type: CALL_SUBJECT_TYPE, id: callID },
    clear: {
      connectionID: account.connectionID,
      grantID: account.grantID,
      provider: account.provider,
      origin: account.origin,
    },
  });
}
