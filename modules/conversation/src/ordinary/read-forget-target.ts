import type { ReadTx } from '@heynixie/kernel';
import type { ReadRecord } from '@heynixie/threads';
import type { ChatScope } from '../chat/types.ts';
import { CONVERSATION_THREAD_ID } from '../constants.ts';
import { readCanonical } from './read-canonical.ts';

export async function readForgetTarget(
  tx: ReadTx<ChatScope>,
  messageID: string,
  readRecord: ReadRecord,
  scrubText: (text: string) => string,
) {
  let row = await readTarget(tx, messageID);

  if (row === undefined) {
    const [delivery] = await readRecord(tx.wired, CONVERSATION_THREAD_ID, {
      messageID,
      limit: 1,
      includesReference: true,
    });

    if (delivery?.reference?.type !== 'conversation.message') {
      return null;
    }

    row = await readTarget(tx, delivery.reference.id);
  }

  if (row === undefined) {
    return null;
  }

  const payload = await tx.readPayload(row.event_id);
  const [message] = await readCanonical(tx, [row]);

  const words = message?.words;

  return {
    threadID: row.thread_id,
    messageID: row.message_id,
    erased: payload.kind === 'erased',
    text: words === null || words === undefined ? null : scrubText(words.text),
  };
}

function readTarget(tx: ReadTx<ChatScope>, messageID: string) {
  return tx.db
    .selectFrom('conversation_messages')
    .selectAll()
    .where((eb) =>
      eb.or([eb('message_id', '=', messageID), eb('source_message_id', '=', messageID)]),
    )
    .executeTakeFirst();
}
