import type { WriteTx } from '@heynixie/kernel';
import { SEND_KINDS, SEND_SUBJECT_TYPE } from '../constants.ts';
import { readOpenSendID } from '../state/read-open-send-id.ts';
import type { OutgoingText, TextsScope } from '../types.ts';
import { buildTextDigest } from './build-text-digest.ts';

interface BeganSend extends Pick<OutgoingText, 'to' | 'body'> {
  readonly actionID: string;
}

// Notes that a send is about to go out. A send that you had nixie try again keeps its first note.
export async function writeSendBegan(tx: WriteTx<TextsScope>, send: BeganSend): Promise<void> {
  const openID = await readOpenSendID(tx, send.actionID);

  if (openID !== null) {
    return;
  }

  await tx.append({
    kind: SEND_KINDS.began,
    subject: tx.newSubject(SEND_SUBJECT_TYPE),
    clear: { actionID: send.actionID, digest: buildTextDigest(tx, send) },
  });
}
