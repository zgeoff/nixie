import {
  CONTEXT_IMPORTED_KIND,
  CONTEXT_ROLE,
  COPIED_FROM_ROLE,
  EVENT_TARGET_TYPE,
} from '@heynixie/conversation';
import type { EventEnvelope, EventLog, JsonObject } from '@heynixie/events';
import { importEvents } from '@heynixie/events/import';
import type { ReadTransaction } from '@heynixie/storage';
import { MESSAGE_SUBJECT_TYPE } from '@heynixie/threads/import';
import type { FeatureImporter, StagedStore } from '@heynixie/v1-import/extension';
import { buildConversationEvents } from './build-conversation-events.ts';
import { collectConversationMismatches } from './collect-conversation-mismatches.ts';
import type { StagedConversation, StagedMessage } from './collect-conversation-mismatches.ts';
import { OPENED_V1_KINDS, collectConversationPlan } from './collect-conversation-plan.ts';
import { createMessageShortIDs } from './create-message-short-ids.ts';
import type { HistoryEvent, KeyGone, PlannedMessage } from './types.ts';

// Imports the turns of the v1 conversation as messages of its thread, so the owner can read and
// forget them. It reads only the imported history, claims no v1 table, and writes only events.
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

  const records = buildConversationEvents(plan, {
    systemID: target.actors.systemID,
    assistantID: target.actors.assistantID,
    newID: () => crypto.randomUUID(),
    newShortID: createMessageShortIDs(),
  });

  const result = await target.write((tx, log) => importEvents(tx, log, records));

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
  const v1 = clear['v1'];
  const sequence = isJsonObject(v1) ? v1['sequence'] : null;

  if (typeof sequence !== 'number') {
    throw new TypeError(`history event ${eventID} names no v1 sequence`);
  }

  return sequence;
}

function isJsonObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// The history import marks a key gone with no v1 erasure behind it as lost or discarded.
function pickKeyGone(clear: JsonObject): KeyGone {
  const v1 = clear['v1'];
  const keyGone = isJsonObject(v1) ? v1['keyGone'] : undefined;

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

function countGone(messages: readonly PlannedMessage[], keyGone: KeyGone): number {
  return messages.filter(
    (message) => message.content.kind === 'erased' && message.content.keyGone === keyGone,
  ).length;
}

async function readMismatches(target: StagedStore) {
  const read = await target.read(async (tx, log) => {
    const events = await readHistoryEvents(tx, log);
    const staged = await readStaged(tx, log);

    return { events, staged };
  });

  const plan = collectConversationPlan(read.events);

  if (plan.damaged.length > 0) {
    return plan.damaged.map((detail) => ({ what: 'conversation history', detail }));
  }

  return collectConversationMismatches(plan, read.staged);
}

// The conversation's imported events, read back through the log as any reader sees them.
async function readStaged(tx: ReadTransaction, log: EventLog): Promise<StagedConversation> {
  const messages = new Map<string, StagedMessage>();

  let contextCopies: string[] = [];

  for await (const envelope of readAllEvents(tx, log)) {
    if (envelope.kind === CONTEXT_IMPORTED_KIND) {
      contextCopies = collectCopiedFrom(envelope);
    } else if (envelope.subject.type === MESSAGE_SUBJECT_TYPE) {
      const message = await readStagedMessage(tx, log, envelope);

      messages.set(envelope.subject.id, message);
    }
  }

  return { messages, contextCopies };
}

function collectCopiedFrom(envelope: EventEnvelope): string[] {
  return envelope.references
    .filter(
      (reference) =>
        reference.role === COPIED_FROM_ROLE && reference.target.type === EVENT_TARGET_TYPE,
    )
    .map((reference) => reference.target.id);
}

async function readStagedMessage(
  tx: ReadTransaction,
  log: EventLog,
  envelope: EventEnvelope,
): Promise<StagedMessage> {
  const read = await log.readPayload(tx, envelope.eventID);

  const value = read.kind === 'present' ? read.payload['value'] : null;
  const text = isJsonObject(value) ? value['text'] : null;
  const type = envelope.clear['type'];
  const context = envelope.references.find((reference) => reference.role === CONTEXT_ROLE);

  return {
    forgotten: envelope.payload.kind === 'erased',
    text: typeof text === 'string' ? text : null,

    // A feature's own message names the feature. The user's words and the assistant's are plain text.
    sender: typeof type === 'string' && type !== 'threads.text' ? pickFeature(type) : null,
    hasShortID: envelope.shortID !== null,
    copiedFrom: collectCopiedFrom(envelope),
    contextID: context?.target.id ?? null,
  };
}

function pickFeature(type: string): string {
  return type.slice(0, type.indexOf('.'));
}
