import type { ReadTx } from '@heynixie/kernel';
import type { ChatScope } from '../chat/types.ts';
import { readCanonical } from './read-canonical.ts';
import type { OrdinaryMessage, ReadImportedWords } from './types.ts';

export async function readInspectionMessage(
  tx: ReadTx<ChatScope>,
  messageID: string,
  readImportedWords?: ReadImportedWords,
): Promise<OrdinaryMessage | null> {
  const row = await tx.db
    .selectFrom('conversation_messages')
    .selectAll()
    .where((eb) =>
      eb.or([eb('message_id', '=', messageID), eb('source_message_id', '=', messageID)]),
    )
    .where('is_user_only', '=', 0)
    .executeTakeFirst();

  if (row === undefined) {
    return null;
  }

  const [message] = await readCanonical(tx, [row], readImportedWords);

  return message ?? null;
}
