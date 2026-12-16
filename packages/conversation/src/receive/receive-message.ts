import type { WriteTx } from '@heynixie/core';
import invariant from 'tiny-invariant';
import { MESSAGE_SUBJECT_TYPE, RECEIVED_KIND } from '../constants.ts';
import type { Received, ReceivedItem, ReceivedOpen } from '../types.ts';

// Runs in the caller's transaction. A repeat of a key the sender already delivered appends
// nothing and returns the first receipt, even after that message was forgotten.
export function receiveMessage(tx: WriteTx, sender: string, item: ReceivedItem): Received {
  if (item.key === '' || (item.text.trim() === '' && item.file === undefined)) {
    throw new Error(
      `${sender} delivered an item with an empty key, or with neither text nor a file`,
    );
  }

  const keyDigest = tx.fingerprint(item.key);

  const delivered = tx.get(
    'SELECT message_id FROM conversation_deliveries WHERE sender = ? AND key_digest = ?',
    sender,
    keyDigest,
  );

  if (delivered !== undefined) {
    const receipt = delivered['message_id'];

    invariant(typeof receipt === 'string', 'conversation_deliveries.message_id is TEXT');

    return { kind: 'accepted', receipt };
  }

  const messageID = tx.newID();
  const open: ReceivedOpen = { sender, keyDigest };

  tx.append({
    kind: RECEIVED_KIND,
    subject: { type: MESSAGE_SUBJECT_TYPE, id: messageID },
    payload:
      item.file === undefined ? { text: item.text } : { text: item.text, file: { ...item.file } },
    open: { ...open },
    references: item.source === undefined ? [] : [{ role: 'copies', target: item.source }],
  });

  return { kind: 'accepted', receipt: messageID };
}
