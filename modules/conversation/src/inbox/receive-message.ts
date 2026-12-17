import type { Received } from '@heynixie/agent';
import type { WriteTx } from '@heynixie/kernel';
import { MESSAGE_SUBJECT_TYPE, RECEIVED_KIND } from '../constants.ts';
import type { ConversationScope, ReceivedItem } from '../types.ts';

// Runs in the caller's transaction. A repeat of a key the sender already delivered appends
// nothing and returns the first receipt, even after that message was forgotten.
export async function receiveMessage(
  tx: WriteTx<ConversationScope>,
  sender: string,
  item: ReceivedItem,
): Promise<Received> {
  if (item.key === '' || (item.text.trim() === '' && item.file === undefined)) {
    throw new Error(
      `${sender} delivered an item with an empty key, or with neither text nor a file`,
    );
  }

  const keyDigest = tx.fingerprint(item.key);

  const delivered = await tx.db
    .selectFrom('conversation_deliveries')
    .select('message_id')
    .where('sender', '=', sender)
    .where('key_digest', '=', keyDigest)
    .executeTakeFirst();

  if (delivered !== undefined) {
    return { kind: 'accepted', receipt: delivered.message_id };
  }

  const subject = tx.newSubject(MESSAGE_SUBJECT_TYPE);

  await tx.append({
    kind: RECEIVED_KIND,
    subject,
    payload:
      item.file === undefined ? { text: item.text } : { text: item.text, file: { ...item.file } },
    clear: { sender, keyDigest },
    references: item.source === undefined ? [] : [{ role: 'copies', target: item.source }],
  });

  return { kind: 'accepted', receipt: subject.id };
}
