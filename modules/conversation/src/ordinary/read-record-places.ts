import type { ReadTx } from '@heynixie/kernel';
import type { OrdinaryRecordLookup } from '@heynixie/threads';
import type { ChatScope } from '../chat/types.ts';
import { pickRecordSender } from './pick-record-sender.ts';
import { pickRecordSpeaker } from './pick-record-speaker.ts';
import { readCanonical } from './read-canonical.ts';
import { readEarlierSharePlaces } from './read-earlier-share-places.ts';
import type { EarlierShareReads } from './read-earlier-share-places.ts';
import { schemas } from './schemas.ts';
import type { OrdinaryOptions, RecordPlaceQuery } from './types.ts';

export async function readRecordPlaces(
  tx: ReadTx<ChatScope>,
  query: RecordPlaceQuery,
  options: Pick<OrdinaryOptions, 'scrubText'>,
  reads: EarlierShareReads,
): ReturnType<OrdinaryRecordLookup['readPlaces']> {
  let select = tx.db.selectFrom('conversation_threads').select('thread_id');

  if (query.threadID !== undefined) {
    select = select.where('thread_id', '=', query.threadID);
  }

  const threads = await select.execute();

  if (query.threadID !== undefined && threads.length === 0) {
    return null;
  }

  const memberships = await tx.db.selectFrom('conversation_participants').selectAll().execute();

  const inbox = memberships.find((one) => one.inbox_id === query.inboxID);

  if (query.inboxID !== undefined && inbox === undefined) {
    return null;
  }

  const selectedIDs =
    query.participantID === undefined
      ? threads.map((thread) => thread.thread_id)
      : memberships
          .filter((one) => one.agent_id === query.participantID && one.left_seq === null)
          .map((one) => one.thread_id);

  const selected = new Set(selectedIDs);

  const destinations = threads
    .filter((thread) => selected.has(thread.thread_id))
    .map((thread) => ({
      threadID: thread.thread_id,
      inboxes: memberships
        .filter(
          (one) =>
            one.thread_id === thread.thread_id &&
            (query.inboxID === undefined || one.inbox_id === query.inboxID),
        )
        .map((one) => ({ inboxID: one.inbox_id, participantID: one.agent_id })),
    }));

  if (destinations.length === 0) {
    return { threads: destinations, places: [] };
  }

  let messages = tx.db
    .selectFrom('conversation_messages')
    .selectAll()
    .where('is_user_only', '=', 0);

  if (query.threadID !== undefined) {
    messages = messages.where('thread_id', '=', query.threadID);
  }

  if (query.messageID !== undefined) {
    const messageID = query.messageID;

    messages = messages.where((eb) =>
      eb.or([eb('message_id', '=', messageID), eb('source_message_id', '=', messageID)]),
    );
  }

  if (query.fromMs !== undefined) {
    messages = messages.where('at_ms', '>=', query.fromMs);
  }

  if (query.toMs !== undefined) {
    messages = messages.where('at_ms', '<=', query.toMs);
  }

  const rows = await messages.orderBy('seq', 'asc').execute();

  const shares =
    inbox === undefined
      ? []
      : await tx.db
          .selectFrom('conversation_shares')
          .select('message_id')
          .where('membership_id', '=', inbox.membership_id)
          .execute();

  const shared = new Set(shares.map((share) => share.message_id));

  const named = rows
    .filter((row) => selected.has(row.thread_id))
    .map((row) => ({ row, metadata: schemas.messageMetadata.parse(JSON.parse(row.metadata)) }))
    .filter(
      (one) =>
        inbox === undefined ||
        shared.has(one.row.message_id) ||
        one.metadata.recipientMembershipIDs.includes(inbox.membership_id) ||
        (one.metadata.sourceInboxID === inbox.inbox_id && one.metadata.sourceMessageID !== null),
    );

  const failures = query.includesFailures
    ? await readCanonical(
        tx,
        named.filter((one) => one.metadata.turnID !== null).map((one) => one.row),
      )
    : [];

  const places = named.flatMap((namedMessage) => {
    const row = namedMessage.row;
    const metadata = namedMessage.metadata;

    if (metadata.turnID !== null) {
      return [];
    }

    const author = metadata.author;

    const isReply =
      author.kind === 'agent' &&
      metadata.originThreadID === null &&
      metadata.sourceMessageID !== null;

    const who = pickRecordSpeaker(author, isReply);

    if (query.include !== undefined && !query.include.includes(who)) {
      return [];
    }

    const sentBy = pickRecordSender(metadata);

    return [
      {
        kind: 'message' as const,
        messageID: row.message_id,
        threadID: row.thread_id,
        seq: row.seq,
        atMs: row.at_ms,
        who,
        ...(sentBy === null ? {} : { sentBy }),
        ...(metadata.sourceMessageID === null ? {} : { sourceMessageID: metadata.sourceMessageID }),
      },
    ];
  });

  // A read of the whole thread shows the original of each, from the inbox that holds it.
  const earlier =
    inbox === undefined || !selected.has(inbox.thread_id)
      ? []
      : await readEarlierSharePlaces(
          tx,
          {
            threadID: inbox.thread_id,
            inboxID: inbox.inbox_id,
            membershipID: inbox.membership_id,
          },
          reads,
        );

  return {
    threads: destinations,
    places: [
      ...places,
      ...earlier,
      ...failures.flatMap((message) =>
        message.author.kind === 'agent' && message.turnID !== null && message.words !== null
          ? [
              {
                kind: 'failed-turn' as const,
                threadID: message.threadID,
                turnID: message.turnID,
                participantID: message.author.agentID,
                seq: message.seq,
                atMs: message.atMs,
                failure: options.scrubText(message.words.text),
              },
            ]
          : [],
      ),
    ],
  };
}
