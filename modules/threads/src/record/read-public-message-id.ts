import type { ReadTx } from '@heynixie/kernel';
import { pickRowPayload } from '../messages/pick-row-payload.ts';
import type { ThreadsScope } from '../types.ts';

// The ID that everyone knows a message by: of the message it stands for, or else its own. An older
// transcript can name a message by the ID of an inbox's copy.
export async function readPublicMessageID(
  tx: ReadTx<ThreadsScope>,
  messageID: string,
): Promise<string> {
  const row = await tx.db
    .selectFrom('threads_messages')
    .select(['event_id', 'from_kind'])
    .where('message_id', '=', messageID)
    .executeTakeFirst();

  if (row === undefined) {
    return messageID;
  }

  const opened = await tx.readPayload(row.event_id);

  return pickRowPayload(row, opened)?.reference?.id ?? messageID;
}
