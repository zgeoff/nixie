import { pastedSpansSchema } from '@heynixie/conversation/import';
import { UnreadableEventError } from '@heynixie/events';
import type { EventEnvelope, EventLog, JsonObject } from '@heynixie/events';
import { importEvents } from '@heynixie/events/import';
import { FILE_SUBJECT_TYPE } from '@heynixie/files';
import { mintImportShortIDs } from '@heynixie/kernel/import';
import type { ReadTransaction } from '@heynixie/storage';
import {
  MESSAGE_SHORT_ID_PREFIX,
  MESSAGE_SUBJECT_TYPE,
  THREAD_KINDS,
  THREAD_SUBJECT_TYPE,
  parseMessagePayload,
  parseThreadClear,
} from '@heynixie/threads/import';
import type { FeatureImporter, StagedStore } from '@heynixie/v1-import/extension';
import { match } from 'ts-pattern';
import { buildConversationEvents } from './build-conversation-events.ts';
import { collectConversationMismatches } from './collect-conversation-mismatches.ts';
import type { StagedConversation, StagedMessage } from './collect-conversation-mismatches.ts';
import { OPENED_V1_KINDS, collectConversationPlan } from './collect-conversation-plan.ts';
import {
  COPIED_FROM_ROLE,
  COPIES_ROLE,
  EVENT_TARGET_TYPE,
  FILE_SHORT_ID_PREFIX,
} from './constants.ts';
import { readStagedFiles } from './files/read-staged-files.ts';
import { writeMessageFiles } from './files/write-message-files.ts';
import { pickObject } from './pick-object.ts';
import type {
  ConversationPlan,
  FileLinks,
  HistoryEvent,
  KeyGone,
  MessageFiles,
  PlannedMessage,
} from './types.ts';

// Imports the turns of the v1 conversation as conversation messages, with the pictures and the
// recordings they brought, so the owner can read and forget them. It reads only the imported
// history and claims no v1 table.
export function v1Conversation(): FeatureImporter {
  return {
    name: 'conversation',
    tables: [],
    check: () => Promise.resolve([]),
    run: (_source, target) => runConversationImport(target),
    verify: (_source, target) => readMismatches(target),
  };
}

async function runConversationImport(target: StagedStore) {
  const events = await target.read((tx, log) => readHistoryEvents(tx, log));

  const plan = collectConversationPlan(events);

  if (plan.damaged.length > 0) {
    return {
      counts: {},
      excluded: [],
      accounted: {},
      refusals: plan.damaged.map((detail) => ({ code: 'source-damaged', detail })),
    };
  }

  const fileCount = plan.messages.reduce((total, message) => total + countFiles(message), 0);

  // v1 gave its messages and their files no short ID, so each gets a random one in the kernel's form.
  const files = await writeFiles(target, plan, fileCount);

  const result = await target.write(async (tx, log) => {
    const newShortID = await mintImportShortIDs(tx, log, {
      prefix: MESSAGE_SHORT_ID_PREFIX,
      count: plan.messages.length,
      ids: { bytes: (count) => crypto.getRandomValues(new Uint8Array(count)) },
    });

    const records = buildConversationEvents(plan, {
      systemID: target.actors.systemID,
      files,
      newID: () => crypto.randomUUID(),
      newShortID,
    });

    return importEvents(tx, log, records);
  });

  if (result.kind === 'refused') {
    throw new Error(
      `the event log refused an imported conversation event (${result.reason}): ${result.detail}`,
    );
  }

  return {
    counts: {
      'conversation.messages': plan.messages.length,
      'conversation.forgotten': countGone(plan.messages, 'forgotten'),
      'conversation.discarded': countGone(plan.messages, 'discarded'),
      'conversation.lost': countGone(plan.messages, 'lost'),
      'conversation.contextRecords': plan.sessionEventIDs.length,
      'conversation.files': fileCount,
      'conversation.unseenAttachments': plan.unseenAttachments,
    },
    excluded: [],

    // The conversation reads only the imported history, so it claims no table to account for.
    accounted: {},
    unseen: plan.unseen,
  };
}

const HISTORY_PREFIX = 'history.';
const HISTORY_THREAD_TYPE = 'history.thread';

// Every imported history event, opening only the kinds the plan reads.
async function readHistoryEvents(tx: ReadTransaction, log: EventLog): Promise<HistoryEvent[]> {
  const events: HistoryEvent[] = [];

  for await (const envelope of readAllEvents(tx, log)) {
    if (envelope.origin !== 'imported' || !envelope.kind.startsWith(HISTORY_PREFIX)) {
      continue;
    }

    const v1Kind = envelope.kind.slice(HISTORY_PREFIX.length);

    events.push({
      eventID: envelope.eventID,
      v1Sequence: pickV1Sequence(envelope.clear, envelope.eventID),
      atMs: envelope.atMs,
      actorID: envelope.actorID,
      v1Kind,
      thread: envelope.subject.type === HISTORY_THREAD_TYPE ? envelope.subject.id : null,
      attachments: envelope.attachments.length,
      content:
        envelope.payload.kind === 'erased'
          ? {
              kind: 'erased',
              erasedAtMs: envelope.payload.erasedAtMs,
              keyGone: pickKeyGone(envelope.clear),
            }
          : {
              kind: 'present',
              payload: await readOpenedPayload(tx, log, envelope.eventID, v1Kind),
            },
    });
  }

  return events;
}

const PAGE_SIZE = 1000;

async function* readAllEvents(tx: ReadTransaction, log: EventLog): AsyncGenerator<EventEnvelope> {
  let afterSeq = 0;

  for (;;) {
    const page = await log.read(tx, { afterSeq, limit: PAGE_SIZE });

    yield* page;
    const last = page.at(-1);

    if (last === undefined) {
      return;
    }

    afterSeq = last.seq;
  }
}

function pickV1Sequence(clear: JsonObject, eventID: string): number {
  const sequence = pickObject(clear['v1'])?.['sequence'];

  if (typeof sequence !== 'number') {
    throw new TypeError(`history event ${eventID} names no v1 sequence`);
  }

  return sequence;
}

// The history import marks a key gone with no v1 erasure behind it as lost or discarded.
function pickKeyGone(clear: JsonObject): KeyGone {
  const keyGone = pickObject(clear['v1'])?.['keyGone'];

  return keyGone === 'lost' || keyGone === 'discarded' ? keyGone : 'forgotten';
}

async function readOpenedPayload(
  tx: ReadTransaction,
  log: EventLog,
  eventID: string,
  v1Kind: string,
): Promise<JsonObject | null> {
  if (!OPENED_V1_KINDS.has(v1Kind)) {
    return null;
  }

  const read = await log.readPayload(tx, eventID);

  return read.kind === 'present' ? read.payload : null;
}

function countFiles(message: PlannedMessage): number {
  return message.content.kind === 'present' ? message.content.files.length : 0;
}

// The files of each message that brought any, by message ID.
async function writeFiles(
  target: StagedStore,
  plan: ConversationPlan,
  count: number,
): Promise<ReadonlyMap<string, MessageFiles>> {
  const threadID = plan.threadID;

  const files = new Map<string, MessageFiles>();

  if (threadID === null) {
    return files;
  }

  const newShortID = await target.read((tx, log) =>
    mintImportShortIDs(tx, log, {
      prefix: FILE_SHORT_ID_PREFIX,
      count,
      ids: { bytes: (length) => crypto.getRandomValues(new Uint8Array(length)) },
    }),
  );

  for (const message of plan.messages.filter((planned) => countFiles(planned) > 0)) {
    const written = await writeMessageFiles(target, message, {
      threadID,
      newID: () => crypto.randomUUID(),
      newShortID,
    });

    files.set(message.messageID, written);
  }

  return files;
}

function countGone(messages: readonly PlannedMessage[], keyGone: KeyGone): number {
  return messages.filter(
    (message) => message.content.kind === 'erased' && message.content.keyGone === keyGone,
  ).length;
}

async function readMismatches(target: StagedStore) {
  const events = await target.read((tx, log) => readHistoryEvents(tx, log));

  const plan = collectConversationPlan(events);

  if (plan.damaged.length > 0) {
    return plan.damaged.map((detail) => ({ what: 'conversation history', detail }));
  }

  const staged = await readStaged(target, plan);

  return collectConversationMismatches(plan, staged);
}

interface OpenedMessage extends Omit<StagedMessage, 'isTaken' | 'files'> {
  readonly fileIDs: readonly string[];
}

// The conversation's imported events, read back through the log as any reader sees them, with the
// files of each planned message.
async function readStaged(
  target: StagedStore,
  plan: ConversationPlan,
): Promise<StagedConversation> {
  const staged = await target.read(async (tx, log) => {
    const opened = new Map<string, OpenedMessage>();
    const links = new Map<string, FileLinks>();
    const taken = new Set<string>();

    const unreadable: string[] = [];
    let sessionCopies: string[] | null = null;

    for await (const envelope of readAllEvents(tx, log)) {
      try {
        if (envelope.kind === THREAD_KINDS.opened) {
          // Each task that v1 kept open has a thread of its own beside the conversation's.
          if (
            envelope.subject.type === THREAD_SUBJECT_TYPE &&
            envelope.subject.id === plan.threadID
          ) {
            sessionCopies = collectCopiedFrom(envelope);
          }
        } else if (envelope.kind === THREAD_KINDS.taken) {
          for (const messageID of pickTakenIDs(envelope)) {
            taken.add(messageID);
          }
        } else if (envelope.subject.type === MESSAGE_SUBJECT_TYPE) {
          const message = await readStagedMessage(tx, log, envelope);

          opened.set(envelope.subject.id, message);
        } else if (envelope.subject.type === FILE_SUBJECT_TYPE) {
          links.set(envelope.subject.id, {
            messageIDs: collectTargets(envelope, COPIES_ROLE, MESSAGE_SUBJECT_TYPE),
            copiedFrom: collectCopiedFrom(envelope),
          });
        }
      } catch (error) {
        if (!(error instanceof UnreadableEventError)) {
          throw error;
        }

        unreadable.push(`event ${envelope.eventID}: ${error.message}`);
      }
    }

    return { opened, links, taken, unreadable, sessionCopies };
  });

  const messages = new Map<string, StagedMessage>();

  for (const planned of plan.messages) {
    const message = staged.opened.get(planned.messageID);

    if (message !== undefined) {
      const { fileIDs, ...facts } = message;

      messages.set(planned.messageID, {
        ...facts,
        isTaken: message.from === 'assistant' || staged.taken.has(planned.messageID),
        files: await readStagedFiles(target, planned, { fileIDs, links: staged.links }),
      });
    }
  }

  return { messages, sessionCopies: staged.sessionCopies, unreadable: staged.unreadable };
}

function collectCopiedFrom(envelope: EventEnvelope): string[] {
  return collectTargets(envelope, COPIED_FROM_ROLE, EVENT_TARGET_TYPE);
}

function collectTargets(envelope: EventEnvelope, role: string, type: string): string[] {
  return envelope.references
    .filter((reference) => reference.role === role && reference.target.type === type)
    .map((reference) => reference.target.id);
}

function pickTakenIDs(envelope: EventEnvelope): readonly string[] {
  return match(parseThreadClear(envelope.kind, envelope.clear))
    .with({ kind: THREAD_KINDS.taken }, (parsed) => parsed.clear.messageIDs)
    .otherwise(() => []);
}

async function readStagedMessage(
  tx: ReadTransaction,
  log: EventLog,
  envelope: EventEnvelope,
): Promise<OpenedMessage> {
  const read = await log.readPayload(tx, envelope.eventID);

  const message = pickMessageFacts(envelope);

  const value =
    read.kind === 'present'
      ? pickObject(parseMessagePayload(message.kind, read.payload).value)
      : null;

  const text = value?.['text'];
  const fileIDs = value?.['fileIDs'];

  return {
    forgotten: envelope.payload.kind === 'erased',
    text: typeof text === 'string' ? text : null,
    pasted: pastedSpansSchema.safeParse(value?.['pasted']).data ?? [],
    from: message.from,
    hasShortID: envelope.shortID !== null,
    copiedFrom: collectCopiedFrom(envelope),
    threadID: message.threadID,
    fileIDs: Array.isArray(fileIDs) ? fileIDs.filter((id) => typeof id === 'string') : [],
  };
}

type ParsedClear = ReturnType<typeof parseThreadClear>;

type MessageKind = typeof THREAD_KINDS.said | typeof THREAD_KINDS.delivered;

interface MessageFacts {
  readonly kind: MessageKind;
  readonly threadID: string;
  readonly from: StagedMessage['from'];
}

function pickMessageFacts(envelope: EventEnvelope): MessageFacts {
  return match<ParsedClear, MessageFacts>(parseThreadClear(envelope.kind, envelope.clear))
    .with({ kind: THREAD_KINDS.said }, (said) => ({
      kind: said.kind,
      threadID: said.clear.threadID,
      from: 'assistant',
    }))
    .with({ kind: THREAD_KINDS.delivered }, (delivered) => ({
      kind: delivered.kind,
      threadID: delivered.clear.threadID,
      from: delivered.clear.from.kind === 'user' ? 'user' : 'task',
    }))
    .otherwise((other) => {
      throw new Error(`${other.kind} is about a message and holds none`);
    });
}
