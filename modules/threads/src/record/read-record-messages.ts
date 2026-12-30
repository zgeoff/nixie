import type { ReadTx } from '@heynixie/kernel';
import { THREADS_SERVICE } from '../constants.ts';
import { pickRowPayload } from '../messages/pick-row-payload.ts';
import { readMessagePayload } from '../messages/read-message-payload.ts';
import { toMessage } from '../messages/to-message.ts';
import type { AnyMessageType, ThreadsScope } from '../types.ts';
import type { RecordQuery, RecordedMessage } from './types.ts';

export interface RecordRead {
  readonly threadID: string;
  readonly query: RecordQuery;
}

// One page of what the user's own view shows of a thread, oldest first. A page before a message, or
// the newest page, reads newest first and turns round. A page from a message that the thread doesn't
// have is empty, because one that starts elsewhere would skip some of it without a word.
export async function readRecordMessages(
  tx: ReadTx<ThreadsScope>,
  read: RecordRead,
  types: ReadonlyMap<string, AnyMessageType>,
): Promise<readonly RecordedMessage[]> {
  const threadID = read.threadID;
  const query = read.query;
  const cursor = query.after ?? query.before;
  const from = cursor === undefined ? null : await readPlace(tx, threadID, cursor);

  if (cursor !== undefined && from === null) {
    return [];
  }

  const isBackward = query.before !== undefined || query.isNewest === true;
  const direction = isBackward ? 'desc' : 'asc';
  const past = query.after === undefined ? '<' : '>';

  let select = tx.db
    .selectFrom('threads_messages')
    .selectAll()
    .where('thread_id', '=', threadID)

    // A held late result and a dropped one never reached the thread.
    .where('state', 'in', ['unread', 'taken', 'shown'])

    // What the service tells a thread, such as a late result, is for whoever runs it.
    .where((eb) => eb.or([eb('type', '=', 'threads.text'), eb('sender', '!=', THREADS_SERVICE)]))
    .orderBy('seq', direction)
    .limit(query.limit);

  const hidden = [...types].flatMap(([name, type]) =>
    type.isForThread === true ||
    (query.omitsReferenceTypes === true && type.readValue !== undefined)
      ? [name]
      : [],
  );

  if (hidden.length > 0) {
    select = select.where('type', 'not in', hidden);
  }

  if (query.types !== undefined) {
    select = select.where('type', 'in', query.types);
  }

  if (query.isForgotten === true) {
    select = select.where('is_forgotten', '=', 1);
  }

  if (query.isFromUser === true) {
    select = select.where('from_kind', 'in', ['user', 'heard']);
  }

  if (query.messageID !== undefined) {
    select = select.where('message_id', '=', query.messageID);
  }

  if (query.delivery !== undefined) {
    select = select
      .where('sender', '=', query.delivery.sender)
      .where('sender_key', '=', tx.fingerprint(query.delivery.key));
  }

  if (query.fromSeq !== undefined) {
    select = select.where('seq', '>=', query.fromSeq);
  }

  if (query.toSeq !== undefined) {
    select = select.where('seq', '<=', query.toSeq);
  }

  if (from !== null) {
    select = select.where('seq', past, from);
  }

  const rows = await select.execute();
  const payloads = await tx.readPayloads(rows.map((row) => row.event_id));

  const messages = await Promise.all(
    rows.map(async (row): Promise<RecordedMessage> => {
      const payload = payloads.get(row.event_id);

      const said = await readMessagePayload(tx.wired, row, payload, types);

      const isUnreadable = payload?.kind === 'present' && said === null;
      const reference = isUnreadable ? pickRowPayload(row, payload)?.reference : said?.reference;

      const isErased =
        isUnreadable && reference !== undefined ? await tx.readIsErased(reference) : false;

      const state = isUnreadable ? 'damaged' : pickState(payload?.kind);

      return Object.assign(toMessage(row, said, types), {
        threadID: row.thread_id,
        seq: row.seq,
        sender: row.sender,
        ...(query.includesReference === true && reference !== undefined ? { reference } : {}),
        state: isErased ? 'forgotten' : state,
      });
    }),
  );

  return isBackward ? messages.toReversed() : messages;
}

// The place of a message in the thread, or null when the thread has no such message.
async function readPlace(
  tx: ReadTx<ThreadsScope>,
  threadID: string,
  messageID: string,
): Promise<number | null> {
  const row = await tx.db
    .selectFrom('threads_messages')
    .select('seq')
    .where('message_id', '=', messageID)
    .where('thread_id', '=', threadID)
    .executeTakeFirst();

  return row?.seq ?? null;
}

function pickState(kind: 'present' | 'erased' | 'damaged' | undefined): RecordedMessage['state'] {
  if (kind === 'present') {
    return 'present';
  }

  return kind === 'damaged' ? 'damaged' : 'forgotten';
}
