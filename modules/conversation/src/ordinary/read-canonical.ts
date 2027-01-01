import type { ReadTx } from '@heynixie/kernel';
import type { Selectable } from 'kysely';
import type { ChatScope } from '../chat/types.ts';
import { schemas } from './schemas.ts';
import type { OrdinaryMessage, OrdinaryTables } from './types.ts';

export async function readCanonical(
  tx: ReadTx<ChatScope>,
  rows: readonly Selectable<OrdinaryTables['conversation_messages']>[],
): Promise<OrdinaryMessage[]> {
  const payloads = await tx.readPayloads(rows.map((row) => row.event_id));

  const messages: OrdinaryMessage[] = [];

  for (const row of rows) {
    const metadata = schemas.messageMetadata.parse(JSON.parse(row.metadata));
    const payload = payloads.get(row.event_id);

    const sourceErased =
      metadata.sourceMessageID === null
        ? false
        : await tx.readIsErased({ type: 'threads.message', id: metadata.sourceMessageID });

    const contents = sourceErased ? undefined : payload;

    const isReply =
      metadata.author.kind === 'agent' &&
      metadata.originThreadID === null &&
      metadata.sourceMessageID !== null;

    const recordedAuthor =
      contents?.kind === 'present' ? contents.payload['replyAuthor'] : undefined;

    // Trigger notes and notices share an author. Notices for the user never go to an inbox,
    // but a note can also wake nobody, so the recipient count can't distinguish them.
    const transcriptOnly =
      metadata.author.kind === 'feature' &&
      metadata.author.feature === 'conversation' &&
      row.is_user_only === 0;

    messages.push({
      ...(transcriptOnly ? { visibility: 'transcript' as const } : {}),
      messageID: row.message_id,
      threadID: row.thread_id,
      seq: row.seq,
      atMs: row.at_ms,
      ...metadata,
      ...(isReply
        ? {
            replyAuthor: schemas.replyAuthor.safeParse(recordedAuthor).data ?? null,
          }
        : {}),
      words:
        contents?.kind === 'present'
          ? (schemas.messageWords.safeParse(contents.payload).data ?? null)
          : null,
    });
  }

  return messages;
}
