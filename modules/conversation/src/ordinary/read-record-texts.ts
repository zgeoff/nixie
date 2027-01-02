import type { ReadTx } from '@heynixie/kernel';
import type { OrdinaryRecordLookup } from '@heynixie/threads';
import type { ChatScope } from '../chat/types.ts';
import { readCanonical } from './read-canonical.ts';
import type { EarlierShareReads } from './read-earlier-share-places.ts';
import { readInboxMessage } from './read-inbox-message.ts';
import { readKeptMessage } from './read-kept-message.ts';
import { showHistoryMessage } from './show-history-message.ts';
import type { OrdinaryMessage, OrdinaryOptions } from './types.ts';

type Texts = Awaited<ReturnType<OrdinaryRecordLookup['readTexts']>>;

// The words of each place in the log, by its ID. The ID of a delivery opens the message it refers to.
export async function readRecordTexts(
  tx: ReadTx<ChatScope>,
  messageIDs: readonly string[],
  options: Pick<OrdinaryOptions, 'scrubText'>,
  reads: EarlierShareReads,
): Promise<Texts> {
  const rows =
    messageIDs.length === 0
      ? []
      : await tx.db
          .selectFrom('conversation_messages')
          .selectAll()
          .where('message_id', 'in', messageIDs)
          .where('is_user_only', '=', 0)
          .execute();

  const messages = await readCanonical(tx, rows);

  const texts = new Map(
    messages.map((message) => [message.messageID, toText(message, options.scrubText)]),
  );

  for (const messageID of messageIDs.filter((id) => !texts.has(id))) {
    const delivery = await readKeptMessage(tx, messageID, reads.readRecord);

    const message =
      delivery?.reference === undefined
        ? null
        : await readInboxMessage(
            tx,
            { inboxID: delivery.threadID, messageID: delivery.reference.id },
            reads.readHistory,
          );

    const text = message === null ? null : toText(message, options.scrubText);

    texts.set(messageID, text);
  }

  return texts;
}

function toText(message: OrdinaryMessage, scrubText: (text: string) => string) {
  const shown = showHistoryMessage(message, scrubText);

  return shown.text === null
    ? null
    : {
        text: shown.text,
        ...(shown.fileIDs === undefined ? {} : { fileIDs: shown.fileIDs }),
        ...(shown.pasted === undefined ? {} : { pasted: shown.pasted }),
      };
}
