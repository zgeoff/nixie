import type { WriteTx } from '@heynixie/kernel';
import { SEND_KINDS, SEND_SUBJECT_TYPE } from '../constants.ts';
import { readOpenSendID } from '../state/read-open-send-id.ts';
import type { TextsScope } from '../types.ts';

// Notes that a send is settled. One that never began has no note to end.
export async function writeSendEnded(tx: WriteTx<TextsScope>, actionID: string): Promise<void> {
  const openID = await readOpenSendID(tx, actionID);

  if (openID !== null) {
    await tx.append({
      kind: SEND_KINDS.ended,
      subject: { type: SEND_SUBJECT_TYPE, id: openID },
      clear: { actionID },
    });
  }
}
