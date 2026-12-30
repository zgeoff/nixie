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

  return Promise.all(
    rows.map(async (row) => {
      const payload = payloads.get(row.event_id);
      const metadata = schemas.messageMetadata.parse(JSON.parse(row.metadata));

      const sourceErased =
        metadata.sourceMessageID === null
          ? false
          : await tx.readIsErased({ type: 'threads.message', id: metadata.sourceMessageID });

      const contents = payload?.kind === 'present' && !sourceErased ? payload.payload : null;

      const isReply =
        metadata.author.kind === 'agent' &&
        metadata.originThreadID === null &&
        metadata.sourceMessageID !== null;

      return {
        messageID: row.message_id,
        threadID: row.thread_id,
        seq: row.seq,
        atMs: row.at_ms,
        ...metadata,
        ...(isReply
          ? { replyAuthor: schemas.replyAuthor.safeParse(contents?.['replyAuthor']).data ?? null }
          : {}),
        words: schemas.messageWords.safeParse(contents).data ?? null,
      };
    }),
  );
}
