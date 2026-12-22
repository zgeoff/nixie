import { defineFeature } from '@heynixie/kernel';
import type { ReadTx, UntypedCapability, WriteTx } from '@heynixie/kernel';
import { isOneOf } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import type {
  Received,
  ReplyItem,
  RequestEnded,
  RequestVerdict,
  Thread,
  ThreadAuthor,
  ThreadMessage,
  ThreadPool,
  ThreadRead,
  TurnEnded,
} from '../../types.ts';

export interface ChatTables {
  readonly chat_messages: {
    message_id: string;
    thread_id: string;
    event_id: string;
    seq: number;
    at_ms: number;
    author: string;
    sender: string | null;
    reply_key: string | null;
    short_id: string | null;
    message_type: string | null;
    final: number;

    // The message's marks as a JSON array.
    marks: string;
  };

  // Each request end the loop handed a thread that committed, as a task's meter keeps them.
  readonly chat_meter: {
    request_id: string;
    thread_id: string;
    answered: number;
    has_usage: number;
  };
}

interface ChatScope {
  readonly name: 'chat';
  readonly tables: ChatTables;
  readonly subjects: 'chat.message';
}

// What the stand-in needs from the started host, bound once the host runs.
export interface ChatBinding {
  readonly capability: UntypedCapability;
  readonly read: <T>(work: (tx: ReadTx<ChatScope>) => Promise<T>) => Promise<T>;
  readonly write: <T>(work: (tx: WriteTx<ChatScope>) => Promise<T>) => Promise<T>;
}

export interface ThreadExtras {
  readonly threadID: string;
  readonly system?: string;
  readonly canEndSilently?: boolean;
  readonly idleWake?: Thread['idleWake'];
  readonly hasHeadsUp?: boolean;
  readonly keepsRetrying?: boolean;
  readonly requestLimit?: number | null;

  // Read on each list, so a test can move a task to its next run between rounds of work.
  scopeID?: string;

  // Whether the thread has ended, as a task's does, so its inbox is unavailable.
  readonly isEnded?: () => boolean;

  // Answers each request's end the loop hands the thread, as a task's limits would.
  readonly requestEnded?: (end: RequestEnded) => RequestVerdict;

  // Words the thread's own failed turns, as a task does.
  readonly renderFailure?: Thread['renderFailure'];

  // Sees each turn's end in the transaction that records it; a throw rolls that transaction back.
  readonly turnEnded?: (end: TurnEnded) => void;
}

const AUTHORS = ['owner', 'assistant', 'sender'] as const satisfies readonly ThreadAuthor[];

const OWNER_LINE = {
  author: 'owner',
  sender: null,
  replyKey: null,
  messageType: null,
  isFinal: false,
  marks: [],
} as const;

const METERED = z.object({
  threadID: z.string(),
  requestID: z.string(),
  isAnswered: z.boolean(),
  hasUsage: z.boolean(),
});

const POSTED = z.object({
  threadID: z.string(),
  author: z.enum(AUTHORS),
  final: z.boolean(),
  sender: z.string().nullable(),
  replyKey: z.string().nullable(),
  messageType: z.string().nullable(),
  marks: z.array(z.string()).default([]),
});

export interface DeliveredLine {
  readonly threadID: string;
  readonly sender: string;
  readonly messageType: string;
  readonly text: string;
  readonly marks: readonly string[];
}

// Stand-in threads on real storage: each message is an event the chat feature owns, the owner and
// senders post through the host, and the loop's replies arrive through each thread's port.
export function createStubChat(threads: readonly ThreadExtras[]) {
  const kit = defineFeature<ChatTables>()({
    name: 'chat',
    subjects: { message: { shortIDPrefix: 'msg' } },
    migrations: [
      {
        name: 'create-messages',
        up: (db) =>
          db.schema
            .createTable('chat_messages')
            .addColumn('message_id', 'text', (column) => column.primaryKey())
            .addColumn('thread_id', 'text', (column) => column.notNull())
            .addColumn('event_id', 'text', (column) => column.notNull())
            .addColumn('seq', 'integer', (column) => column.notNull())
            .addColumn('at_ms', 'integer', (column) => column.notNull())
            .addColumn('author', 'text', (column) => column.notNull())
            .addColumn('sender', 'text')
            .addColumn('reply_key', 'text')
            .addColumn('short_id', 'text')
            .addColumn('message_type', 'text')
            .addColumn('final', 'integer', (column) => column.notNull())
            .addColumn('marks', 'text', (column) => column.notNull())
            .execute(),
      },
      {
        name: 'create-meter',
        up: (db) =>
          db.schema
            .createTable('chat_meter')
            .addColumn('request_id', 'text', (column) => column.primaryKey())
            .addColumn('thread_id', 'text', (column) => column.notNull())
            .addColumn('answered', 'integer', (column) => column.notNull())
            .addColumn('has_usage', 'integer', (column) => column.notNull())
            .execute(),
      },
    ],
  });

  const messages = kit.projection({
    name: 'messages',
    version: '1',
    kinds: ['chat.posted'],
    reset: async (db) => {
      await db.deleteFrom('chat_messages').execute();
    },
    apply: async (db, event) => {
      const posted = POSTED.parse(event.clear);

      await db
        .insertInto('chat_messages')
        .values({
          message_id: event.subject.id,
          thread_id: posted.threadID,
          event_id: event.eventID,
          seq: event.seq,
          at_ms: event.atMs,
          author: posted.author,
          sender: posted.sender,
          reply_key: posted.replyKey,
          short_id: event.shortID,
          message_type: posted.messageType,
          final: posted.final ? 1 : 0,
          marks: JSON.stringify(posted.marks),
        })
        .execute();
    },
    forget: () => Promise.resolve(),
  });

  const meter = kit.projection({
    name: 'meter',
    version: '1',
    kinds: ['chat.metered'],
    reset: async (db) => {
      await db.deleteFrom('chat_meter').execute();
    },
    apply: async (db, event) => {
      const metered = METERED.parse(event.clear);

      await db
        .insertInto('chat_meter')
        .values({
          request_id: metered.requestID,
          thread_id: metered.threadID,
          answered: metered.isAnswered ? 1 : 0,
          has_usage: metered.hasUsage ? 1 : 0,
        })
        .execute();
    },
    forget: () => Promise.resolve(),
  });

  const feature = kit.feature({ operations: {}, projections: [messages, meter] });
  let bound: ChatBinding | null = null;

  const pickBound = (): ChatBinding => {
    invariant(bound !== null, 'bind the stub chat to the started host first');

    return bound;
  };

  const createThread = (extras: ThreadExtras): Thread => {
    const threadID = extras.threadID;
    const requestEnded = extras.requestEnded;
    const turnEnded = extras.turnEnded;

    return {
      threadID,
      get capability() {
        return pickBound().capability;
      },
      receiptType: 'chat.message',
      deliver: kit.port((tx, item: ReplyItem) => writeReply(tx, threadID, item)),
      read: kit.readPort((tx, after: string | null, limit: number) => {
        if (extras.isEnded?.() === true) {
          return Promise.resolve<ThreadRead>({ kind: 'unavailable', reason: 'the thread ended' });
        }

        return readThreadMessages(tx, threadID, after, limit);
      }),
      ...(extras.system === undefined ? {} : { system: extras.system }),
      ...(extras.canEndSilently === undefined ? {} : { canEndSilently: extras.canEndSilently }),
      ...(extras.idleWake === undefined ? {} : { idleWake: extras.idleWake }),
      ...(extras.hasHeadsUp === undefined ? {} : { hasHeadsUp: extras.hasHeadsUp }),
      ...(extras.keepsRetrying === undefined ? {} : { keepsRetrying: extras.keepsRetrying }),
      ...(extras.requestLimit === undefined ? {} : { requestLimit: extras.requestLimit }),
      ...(requestEnded === undefined
        ? {}
        : {
            requestEnded: kit.port(async (tx, end: RequestEnded) => {
              await writeMetered(tx, threadID, end);

              return requestEnded(end);
            }),
          }),
      ...(extras.renderFailure === undefined ? {} : { renderFailure: extras.renderFailure }),
      ...(turnEnded === undefined
        ? {}
        : {
            turnEnded: kit.port((_tx, end: TurnEnded) => {
              turnEnded(end);

              return Promise.resolve();
            }),
          }),
    };
  };

  const created = threads.map((extras) => createThread(extras));

  return {
    feature,
    threads: created,

    // A pool of one slot that lists the threads named, as tasks lists its running tasks.
    pool: (name: string, threadIDs: readonly string[]): ThreadPool => {
      const listThreads = () =>
        created.flatMap((thread, index) => {
          const scopeID = threads[index]?.scopeID;

          if (!threadIDs.includes(thread.threadID)) {
            return [];
          }

          return [scopeID === undefined ? thread : { ...thread, scopeID }];
        });

      return {
        name,
        slots: 1,
        list: kit.readPort(() => Promise.resolve(listThreads())),
        wakesOn: { subjectTypes: ['chat.message'] },
      };
    },
    bind: (binding: ChatBinding) => {
      bound = binding;
    },
    say: (threadID: string, text: string) =>
      pickBound().write((tx) => postMessage(tx, { ...OWNER_LINE, threadID, text })),

    // Delivers a sender's message, with the marks of what its text shows.
    deliverAs: (delivered: DeliveredLine) =>
      pickBound().write((tx) => postMessage(tx, { ...OWNER_LINE, ...delivered, author: 'sender' })),
    readLines: (threadID: string) => pickBound().read((tx) => readLines(tx, threadID)),
    readMeter: (threadID: string) => pickBound().read((tx) => readMeter(tx, threadID)),
  };
}

// A repeat of the reply's key delivers nothing new.
async function writeReply(
  tx: WriteTx<ChatScope>,
  threadID: string,
  item: ReplyItem,
): Promise<Received> {
  const known = await tx.db
    .selectFrom('chat_messages')
    .select('message_id')
    .where('reply_key', '=', item.key)
    .executeTakeFirst();

  if (known !== undefined) {
    return { kind: 'accepted', receipt: known.message_id };
  }

  const receipt = await postMessage(tx, {
    threadID,
    author: 'assistant',
    sender: null,
    replyKey: item.key,
    messageType: null,
    isFinal: item.final,
    text: item.text,
    marks: [],
  });

  return { kind: 'accepted', receipt };
}

interface PostedLine {
  readonly threadID: string;
  readonly author: ThreadAuthor;
  readonly sender: string | null;
  readonly replyKey: string | null;
  readonly messageType: string | null;
  readonly isFinal: boolean;
  readonly text: string;
  readonly marks: readonly string[];
}

async function postMessage(tx: WriteTx<ChatScope>, line: PostedLine): Promise<string> {
  const messageID = tx.newSubject('chat.message').id;

  await tx.append({
    kind: 'chat.posted',
    subject: { type: 'chat.message', id: messageID },
    clear: {
      threadID: line.threadID,
      author: line.author,
      final: line.isFinal,
      sender: line.sender,
      replyKey: line.replyKey,
      messageType: line.messageType,
      ...(line.marks.length === 0 ? {} : { marks: [...line.marks] }),
    },
    payload: { text: line.text },
  });

  return messageID;
}

const MARKS = z.array(z.string());

async function readThreadMessages(
  tx: ReadTx<ChatScope>,
  threadID: string,
  afterMessageID: string | null,
  limit: number,
): Promise<ThreadRead> {
  const after =
    afterMessageID === null
      ? undefined
      : await tx.db
          .selectFrom('chat_messages')
          .select('seq')
          .where('message_id', '=', afterMessageID)
          .executeTakeFirst();

  const rows = await tx.db
    .selectFrom('chat_messages')
    .selectAll()
    .where('thread_id', '=', threadID)
    .where('seq', '>', after?.seq ?? 0)
    .orderBy('seq')
    .limit(limit)
    .execute();

  const read: ThreadMessage[] = [];

  for (const row of rows) {
    const opened = await tx.readPayload(row.event_id);

    const text = opened.kind === 'present' ? opened.payload['text'] : undefined;
    const from = isOneOf(row.author, AUTHORS) ? row.author : 'sender';
    const marksJSON: unknown = JSON.parse(row.marks);
    const marks = MARKS.parse(marksJSON);

    read.push({
      messageID: row.message_id,
      atMs: row.at_ms,
      from,
      ...(row.sender === null ? {} : { sender: row.sender }),
      ...(row.short_id === null ? {} : { shortID: row.short_id }),
      ...(row.message_type === null ? {} : { messageType: row.message_type }),
      text: typeof text === 'string' ? text : null,
      source: { type: 'chat.message', id: row.message_id },
      ...(marks.length === 0 ? {} : { marks }),
    });
  }

  return { kind: 'messages', messages: read };
}

// Records a request's end in the loop's transaction, so a rollback takes it out with the rest.
async function writeMetered(
  tx: WriteTx<ChatScope>,
  threadID: string,
  end: RequestEnded,
): Promise<void> {
  await tx.append({
    kind: 'chat.metered',
    subject: tx.newSubject('chat.message'),
    clear: {
      threadID,
      requestID: end.requestID,
      isAnswered: end.isAnswered,
      hasUsage: end.usage !== null,
    },
    payload: {},
  });
}

export interface ChatLine {
  readonly from: ThreadAuthor;
  readonly text: string | null;
  readonly isFinal: boolean;
}

async function readLines(tx: ReadTx<ChatScope>, threadID: string): Promise<ChatLine[]> {
  const rows = await tx.db
    .selectFrom('chat_messages')
    .select(['message_id', 'final'])
    .where('thread_id', '=', threadID)
    .orderBy('seq')
    .execute();

  const read = await readThreadMessages(tx, threadID, null, rows.length + 1);

  invariant(read.kind === 'messages', 'the stub chat always reads');

  return read.messages.map((message, index) => ({
    from: message.from,
    text: message.text,
    isFinal: rows[index]?.final === 1,
  }));
}

export interface MeterLine {
  readonly requestID: string;
  readonly isAnswered: boolean;
  readonly hasUsage: boolean;
}

async function readMeter(tx: ReadTx<ChatScope>, threadID: string): Promise<MeterLine[]> {
  const rows = await tx.db
    .selectFrom('chat_meter')
    .selectAll()
    .where('thread_id', '=', threadID)
    .orderBy('request_id')
    .execute();

  return rows.map((row) => ({
    requestID: row.request_id,
    isAnswered: row.answered === 1,
    hasUsage: row.has_usage === 1,
  }));
}
