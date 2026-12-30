import type { ReadTx } from '@heynixie/kernel';
import type { ReadRecord } from '@heynixie/threads';
import type { ChatScope } from '../chat/types.ts';
import { readCanonical } from './read-canonical.ts';
import { readKeptMessage } from './read-kept-message.ts';
import type { ReadImportedWords } from './types.ts';

interface ForgetTargetReads {
  readonly readRecord: ReadRecord;
  readonly scrubText: (text: string) => string;
  readonly readImportedWords?: ReadImportedWords | undefined;
}

export async function readForgetTarget(
  tx: ReadTx<ChatScope>,
  messageID: string,
  reads: ForgetTargetReads,
) {
  let row = await readTarget(tx, messageID);

  if (row === undefined) {
    const delivery = await readKeptMessage(tx, messageID, reads.readRecord);

    if (delivery?.reference?.type !== 'conversation.message') {
      return null;
    }

    row = await readTarget(tx, delivery.reference.id);
  }

  if (row === undefined) {
    return null;
  }

  const payload = await tx.readPayload(row.event_id);
  const [message] = await readCanonical(tx, [row], reads.readImportedWords);

  const words = message?.words;

  return {
    threadID: row.thread_id,
    messageID: row.message_id,
    erased: payload.kind === 'erased',
    text: words === null || words === undefined ? null : reads.scrubText(words.text),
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
