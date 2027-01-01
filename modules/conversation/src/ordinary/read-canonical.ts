import type { PayloadOpened, ReadTx } from '@heynixie/kernel';
import type { Selectable } from 'kysely';
import type { ChatScope } from '../chat/types.ts';
import { readParticipation } from './read-participation.ts';
import { schemas } from './schemas.ts';
import type { OrdinaryMessage, OrdinaryTables, OrdinaryWords, ReadImportedWords } from './types.ts';

export async function readCanonical(
  tx: ReadTx<ChatScope>,
  rows: readonly Selectable<OrdinaryTables['conversation_messages']>[],
  readImportedWords?: ReadImportedWords,
): Promise<OrdinaryMessage[]> {
  const named = rows.map((row) => ({
    row,
    metadata: schemas.storedMetadata.parse(JSON.parse(row.metadata)),
  }));

  const sourceIDs = [
    ...new Set(named.flatMap((item) => item.metadata.historySource?.eventID ?? [])),
  ];

  const originIDs = [
    ...new Set(
      named.flatMap((item) =>
        item.metadata.historySource === undefined ? [] : (item.metadata.originThreadID ?? []),
      ),
    ),
  ];

  const [payloads, imported, origins] = await Promise.all([
    tx.readPayloads(rows.map((row) => row.event_id)),
    sourceIDs.length === 0 ? undefined : readImportedWords?.(tx.wired, sourceIDs),
    Promise.all(
      originIDs.map(async (id) => [id, await readParticipation(tx, id, 'historical')] as const),
    ),
  ]);

  const byInbox = new Map(origins);

  const messages: OrdinaryMessage[] = [];

  for (const item of named) {
    const row = item.row;
    const { historySource, originThreadID: recordedOrigin, ...metadata } = item.metadata;
    const payload = payloads.get(row.event_id);

    const originThreadID =
      historySource === undefined || recordedOrigin === null
        ? recordedOrigin
        : (byInbox.get(recordedOrigin)?.threadID ?? null);

    const sourceErased =
      metadata.sourceMessageID === null
        ? false
        : await tx.readIsErased({ type: 'threads.message', id: metadata.sourceMessageID });

    const contents = sourceErased ? undefined : payload;

    const isReply =
      metadata.author.kind === 'agent' &&
      originThreadID === null &&
      metadata.sourceMessageID !== null;

    const recordedAuthor =
      contents?.kind === 'present' ? contents.payload['replyAuthor'] : undefined;

    // Trigger notes and notices share an author. Notices for the user never go to an inbox,
    // but a note can also wake nobody, so the recipient count can't distinguish them.
    const transcriptOnly =
      metadata.author.kind === 'reminder' ||
      (metadata.author.kind === 'feature' &&
        metadata.author.feature === 'conversation' &&
        row.is_user_only === 0);

    messages.push({
      ...(transcriptOnly ? { visibility: 'transcript' as const } : {}),
      messageID: row.message_id,
      threadID: row.thread_id,
      seq: row.seq,
      atMs: row.at_ms,
      ...metadata,
      originThreadID,
      ...(isReply
        ? {
            replyAuthor: schemas.replyAuthor.safeParse(recordedAuthor).data ?? null,
          }
        : {}),
      words: pickWords(contents, historySource, imported),
    });
  }

  return messages;
}

function pickWords(
  payload: PayloadOpened | undefined,
  historySource: { readonly eventID: string; readonly field: 'brief' | 'text' } | undefined,
  imported: Awaited<ReturnType<ReadImportedWords>> | undefined,
): OrdinaryWords | null {
  if (payload?.kind !== 'present') {
    return null;
  }

  if (historySource === undefined) {
    return schemas.messageWords.safeParse(payload.payload).data ?? null;
  }

  const source = imported?.get(historySource.eventID);
  const text = historySource.field === 'brief' ? source?.brief : source?.text;

  return schemas.messageWords.safeParse({ ...source, text }).data ?? null;
}
