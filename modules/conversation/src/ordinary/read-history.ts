import type { ReadTx } from '@heynixie/kernel';
import { findMessageType, text as threadText } from '@heynixie/threads';
import type { RecordQuery, RecordedMessage } from '@heynixie/threads';
import { sql } from 'kysely';
import { CHAT_MESSAGE_TYPES } from '../chat/chat-message-types.ts';
import { parsePostedFiles } from '../chat/operations/parse-posted-files.ts';
import { pickMessageAuthor } from '../chat/operations/pick-message-author.ts';
import { pickMessageText } from '../chat/operations/pick-message-text.ts';
import type { ChatScope, CreateConversationOptions } from '../chat/types.ts';
import { readCanonical } from './read-canonical.ts';
import { readParticipation } from './read-participation.ts';
import { schemas } from './schemas.ts';
import type { OrdinaryMessage, Participant, ReadImportedWords } from './types.ts';

export const HISTORY_LIMIT = 50;

export interface HistoryQuery {
  readonly threadID: string;
  readonly messageID?: string | undefined;
  readonly afterSeq?: number | undefined;
  readonly beforeSeq?: number | undefined;
  readonly limit?: number;
  readonly isNewest?: true;
  readonly includesUserOnly?: true;
  readonly isChatOnly?: true;
}

interface HistoryReads {
  readonly readRecord: (inboxID: string, query: RecordQuery) => Promise<readonly RecordedMessage[]>;
  readonly wordForUser: CreateConversationOptions['wordForUser'];
  readonly readImportedWords?: ReadImportedWords | undefined;
}

export async function readHistory(
  tx: ReadTx<ChatScope>,
  query: HistoryQuery,
  reads: HistoryReads,
): Promise<OrdinaryMessage[]> {
  const limit = query.limit ?? HISTORY_LIMIT + 1;

  if (limit <= 0) {
    return [];
  }

  const [canonical, memberships] = await Promise.all([
    readCanonicalHistory(tx, query, limit, reads.readImportedWords),
    tx.db
      .selectFrom('conversation_participants')
      .select(['inbox_id', 'agent_id'])
      .where('thread_id', '=', query.threadID)
      .execute(),
  ]);

  const recent = query.isChatOnly === true && query.isNewest === true ? canonical : [];
  const oldestChat = recent.length === limit ? recent[0] : undefined;

  const legacyQuery = {
    ...query,
    limit,
    recent,
    ...(oldestChat === undefined ? {} : { afterSeq: oldestChat.seq }),
  };

  const records = await Promise.all(
    memberships.map((membership) =>
      readLegacyHistory(
        tx,
        legacyQuery,
        { inboxID: membership.inbox_id, agentID: membership.agent_id },
        reads,
      ),
    ),
  );

  const ordered = dropRepeatedNotices(
    [...canonical, ...records.flat()].toSorted((left, right) => left.seq - right.seq),
  );

  return query.isNewest === true ? ordered.slice(-limit) : ordered.slice(0, limit);
}

async function readCanonicalHistory(
  tx: ReadTx<ChatScope>,
  query: HistoryQuery,
  limit: number,
  readImportedWords?: ReadImportedWords,
) {
  const direction = query.isNewest === true ? 'desc' : 'asc';

  let select = tx.db
    .selectFrom('conversation_messages')
    .selectAll()
    .where('thread_id', '=', query.threadID)
    .orderBy('seq', direction)
    .limit(limit);

  if (query.includesUserOnly !== true) {
    select = select.where('is_user_only', '=', 0);
  }

  if (query.messageID !== undefined) {
    const messageID = query.messageID;

    select = select.where((eb) =>
      eb.or([eb('message_id', '=', messageID), eb('source_message_id', '=', messageID)]),
    );
  }

  if (query.afterSeq !== undefined) {
    select = select.where('seq', '>', query.afterSeq);
  }

  if (query.beforeSeq !== undefined) {
    select = select.where('seq', '<', query.beforeSeq);
  }

  if (query.isChatOnly !== true) {
    const rows = await select.execute();

    return readCanonical(tx, rows, readImportedWords);
  }

  select = select
    .where(sql`json_extract(metadata, '$.author.kind')`, 'in', ['user', 'agent'])
    .where(sql`json_extract(metadata, '$.turnID')`, 'is', null);

  const visible: OrdinaryMessage[] = [];
  const past = query.isNewest === true ? '<' : '>';
  let next = select;

  while (visible.length < limit) {
    const rows = await next.execute();

    const last = rows.at(-1);

    const messages = await readCanonical(tx, rows, readImportedWords);

    visible.push(...messages.filter((message) => message.words !== null));

    if (last === undefined || rows.length < limit) {
      break;
    }

    next = select.where('seq', past, last.seq);
  }

  const page = visible.slice(0, limit);

  return query.isNewest === true ? page.toReversed() : page;
}

interface LegacyHistory {
  readonly inboxID: string;
  readonly agentID: string;
}

async function readLegacyHistory(
  tx: ReadTx<ChatScope>,
  query: HistoryQuery & { readonly limit: number; readonly recent: readonly OrdinaryMessage[] },
  member: LegacyHistory,
  reads: HistoryReads,
): Promise<OrdinaryMessage[]> {
  const limit = query.limit;

  const recordQuery: RecordQuery = {
    limit,
    omitsReferenceTypes: true,
    ...(query.isChatOnly === true ? { types: ['conversation.posted', 'threads.text'] } : {}),
    ...(query.messageID === undefined ? {} : { messageID: query.messageID }),
    ...(query.afterSeq === undefined ? {} : { fromSeq: query.afterSeq + 1 }),
    ...(query.beforeSeq === undefined ? {} : { toSeq: query.beforeSeq - 1 }),
    ...(query.isNewest === true ? { isNewest: true } : {}),
  };

  const visible: RecordedMessage[] = [];
  let next = recordQuery;

  while (visible.length < limit) {
    const rows = await reads.readRecord(member.inboxID, next);

    const entries = query.isNewest === true ? rows.toReversed() : rows;
    const last = entries.at(-1);

    if (last === undefined) {
      break;
    }

    const candidates = entries.filter((entry) => isLegacyVisible(entry, query));

    const mirrored = await readMirroredIDs(tx, query.threadID, candidates);

    visible.push(...candidates.filter((entry) => !mirrored.has(entry.id)));

    const newerCanonical = query.recent.filter((message) => message.seq > last.seq).length;

    if (
      visible.length + newerCanonical >= limit ||
      query.messageID !== undefined ||
      entries.length < limit
    ) {
      break;
    }

    next =
      query.isNewest === true
        ? { ...recordQuery, toSeq: last.seq - 1 }
        : { ...recordQuery, fromSeq: last.seq + 1 };
  }

  const page = visible.slice(0, limit);

  const originIDs = new Set(
    page.flatMap((entry) =>
      entry.from.kind === 'thread' && entry.from.threadID !== entry.threadID
        ? [entry.from.threadID]
        : [],
    ),
  );

  const resolvedOrigins = await Promise.all(
    [...originIDs].map(async (id) => [id, await readParticipation(tx, id, 'historical')] as const),
  );

  const origins = new Map(resolvedOrigins);

  return Promise.all(
    page.map(async (entry) => {
      const ownText = pickMessageText(entry);

      const origin =
        entry.from.kind === 'thread' ? (origins.get(entry.from.threadID) ?? null) : null;

      const provenance = { agentID: member.agentID, origin };

      if (
        ownText === null &&
        entry.state === 'present' &&
        !CHAT_MESSAGE_TYPES.startedFresh.is(entry)
      ) {
        const text = await reads.wordForUser(tx.wired, entry, member.inboxID);

        return toLegacyMessage(
          entry,
          query,
          text ?? (query.includesUserOnly === true ? '' : null),
          provenance,
        );
      }

      return toLegacyMessage(entry, query, ownText, provenance);
    }),
  );
}

function isLegacyVisible(entry: RecordedMessage, query: HistoryQuery): boolean {
  if (query.isChatOnly === true) {
    return (
      entry.state === 'present' &&
      pickMessageText(entry) !== null &&
      ((entry.from.kind === 'user' && CHAT_MESSAGE_TYPES.posted.is(entry)) ||
        (entry.from.kind === 'thread' &&
          entry.from.threadID === entry.threadID &&
          threadText.is(entry)))
    );
  }

  return (
    !entry.type.startsWith('conversation.inbox-') &&
    (query.includesUserOnly === true ||
      entry.type === 'conversation.failed' ||
      findMessageType(entry)?.isForUser !== true)
  );
}

async function readMirroredIDs(
  tx: ReadTx<ChatScope>,
  threadID: string,
  candidates: readonly RecordedMessage[],
): Promise<ReadonlySet<string | null>> {
  if (candidates.length === 0) {
    return new Set();
  }

  const rows = await tx.db
    .selectFrom('conversation_messages')
    .select('source_message_id')
    .where('thread_id', '=', threadID)
    .where(
      'source_message_id',
      'in',
      candidates.map((entry) => entry.id),
    )
    .execute();

  return new Set(rows.map((row) => row.source_message_id));
}

interface LegacyProvenance {
  readonly agentID: string;
  readonly origin: Participant | null;
}

function toLegacyMessage(
  entry: RecordedMessage,
  query: Pick<HistoryQuery, 'threadID' | 'includesUserOnly'>,
  text: string | null,
  provenance: LegacyProvenance,
): OrdinaryMessage {
  const origin = provenance.origin;

  const author: OrdinaryMessage['author'] =
    origin === null
      ? pickLegacyAuthor(entry, provenance.agentID)
      : { kind: 'agent', agentID: origin.agentID };

  const value = entry.value;
  const legacyAuthor = query.includesUserOnly === true ? pickMessageAuthor(entry) : null;

  const turnID =
    entry.type === 'conversation.failed' &&
    typeof value === 'object' &&
    value !== null &&
    'turnID' in value &&
    typeof value.turnID === 'string'
      ? value.turnID
      : null;

  let words: OrdinaryMessage['words'] = null;

  if (entry.state === 'present' && text !== null) {
    const files = parsePostedFiles(value);
    const typed = schemas.messageWords.safeParse(value);

    words = { ...typed.data, text, ...(files === undefined ? {} : { fileIDs: files }) };
  }

  return {
    threadID: query.threadID,
    messageID: entry.id,
    atMs: entry.atMs,
    seq: entry.seq,
    author,
    originThreadID:
      origin?.threadID ??
      (legacyAuthor?.kind === 'sender' ? (legacyAuthor.threadID ?? null) : null),
    scheduleID: null,
    replyTo: null,
    recipientMembershipIDs: [],
    turnID,
    sourceMessageID: null,
    ...(author.kind === 'agent' && turnID === null ? { replyAuthor: null } : {}),
    ...(CHAT_MESSAGE_TYPES.startedFresh.is(entry) ? ({ state: 'fresh-start' } as const) : {}),
    words,
  };
}

function pickLegacyAuthor(entry: RecordedMessage, agentID: string): OrdinaryMessage['author'] {
  if (entry.from.kind === 'user' || entry.from.kind === 'heard') {
    return { kind: 'user' };
  }

  if (entry.from.kind === 'thread' && entry.from.threadID === entry.threadID) {
    return { kind: 'agent', agentID };
  }

  return { kind: 'feature', feature: entry.sender };
}

// A feature's notice that reached several agents at once stands in the inbox of each. The thread shows
// the first.
function dropRepeatedNotices(messages: readonly OrdinaryMessage[]): readonly OrdinaryMessage[] {
  const shown = new Set<string>();

  return messages.filter((message) => {
    if (message.author.kind !== 'feature' || message.words === null) {
      return true;
    }

    const notice = JSON.stringify([message.atMs, message.author.feature, message.words.text]);
    const isRepeat = shown.has(notice);

    shown.add(notice);

    return !isRepeat;
  });
}
