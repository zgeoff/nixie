import type { EventLog, JsonObject } from '@heynixie/events';
import { importEvents } from '@heynixie/events/import';
import type { Sql } from '@heynixie/storage';
import type { FeatureImporter, StagedStore } from '@heynixie/v1-import/extension';
import { buildConversationEvents } from './build-conversation-events.ts';
import { collectConversationMismatches } from './collect-conversation-mismatches.ts';
import type { StagedConversation, StagedMessage } from './collect-conversation-mismatches.ts';
import { OPENED_V1_KINDS, collectConversationPlan } from './collect-conversation-plan.ts';
import type { ConversationPlan, HistoryEvent } from './types.ts';

// Imports the turns of the v1 conversation as conversation messages, so the owner can read and
// forget them. It reads only the imported history, claims no v1 table, and writes only events.
export function v1Conversation(): FeatureImporter {
  return {
    name: 'conversation',
    tables: [],
    check: () => Promise.resolve([]),
    run: (_source, target) => Promise.resolve(runConversationImport(target)),
    verify: (_source, target) => Promise.resolve(readMismatches(target)),
  };
}

function runConversationImport(target: StagedStore) {
  const plan = readPlan(target);

  const records = buildConversationEvents(plan, {
    systemID: target.actors.systemID,
    newID: () => crypto.randomUUID(),
  });

  const result = target.transaction((sql, log) => importEvents(sql, log, records));

  if (result.kind === 'refused') {
    throw new Error(
      `the event log refused an imported conversation event (${result.reason}): ${result.detail}`,
    );
  }

  return {
    counts: {
      'conversation.messages': plan.messages.length,
      'conversation.forgotten': plan.messages.filter((message) => message.content.kind === 'erased')
        .length,
      'conversation.contextRecords': plan.sessionEventIDs.length,
    },
    excluded: [],
  };
}

function readPlan(target: StagedStore): ConversationPlan {
  return collectConversationPlan(target.transaction((sql, log) => readHistoryEvents(sql, log)));
}

const pageSize = 1000;
const historyPrefix = 'history.';

// Every imported history event, opening only the kinds the plan reads.
function readHistoryEvents(sql: Sql, log: EventLog): HistoryEvent[] {
  const events: HistoryEvent[] = [];
  let afterSeq = 0;

  for (;;) {
    const page = log.read(sql, { afterSeq, limit: pageSize });

    for (const envelope of page) {
      if (envelope.origin !== 'imported' || !envelope.kind.startsWith(historyPrefix)) {
        continue;
      }

      const v1Kind = envelope.kind.slice(historyPrefix.length);

      events.push({
        eventID: envelope.eventID,
        v1Sequence: pickV1Sequence(envelope.open, envelope.eventID),
        atMs: envelope.atMs,
        actorID: envelope.actorID,
        v1Kind,
        thread: envelope.subject.type === 'thread' ? envelope.subject.id : null,
        content:
          envelope.payload.kind === 'erased'
            ? envelope.payload
            : { kind: 'present', payload: readOpenedPayload(sql, log, envelope.eventID, v1Kind) },
      });
    }

    const last = page.at(-1);

    if (last === undefined) {
      return events;
    }

    afterSeq = last.seq;
  }
}

function pickV1Sequence(open: JsonObject | null, eventID: string): number {
  const v1 = open?.['v1'];
  const sequence = isJsonObject(v1) ? v1['sequence'] : null;

  if (typeof sequence !== 'number') {
    throw new TypeError(`history event ${eventID} names no v1 sequence`);
  }

  return sequence;
}

function isJsonObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readOpenedPayload(sql: Sql, log: EventLog, eventID: string, v1Kind: string) {
  if (!OPENED_V1_KINDS.has(v1Kind)) {
    return null;
  }

  const read = log.readPayload(sql, eventID);

  return read.kind === 'present' ? read.payload : null;
}

function readMismatches(target: StagedStore) {
  const plan = readPlan(target);

  const staged = target.transaction((sql, log): StagedConversation => {
    const messages = new Map<string, StagedMessage>();

    for (const message of plan.messages) {
      const found = readStagedMessage(sql, log, message.messageID);

      if (found !== null) {
        messages.set(message.messageID, found);
      }
    }

    return {
      messages,
      contextCopies: plan.contextID === null ? [] : readCopies(sql, 'context', plan.contextID),
    };
  });

  return collectConversationMismatches(plan, staged);
}

function readStagedMessage(sql: Sql, log: EventLog, messageID: string): StagedMessage | null {
  const row = sql.get(
    'SELECT event_id, forgotten, context_id FROM conversation_messages WHERE message_id = ?',
    messageID,
  );

  if (row === undefined) {
    return null;
  }

  const eventID = row['event_id'];
  const contextID = row['context_id'];

  if (typeof eventID !== 'string' || (contextID !== null && typeof contextID !== 'string')) {
    throw new TypeError(
      `conversation_messages holds a row of an unexpected shape for ${messageID}`,
    );
  }

  const read = log.readPayload(sql, eventID);
  const text = read.kind === 'present' ? read.payload['text'] : null;

  return {
    forgotten: row['forgotten'] === 1,
    text: typeof text === 'string' ? text : null,
    copiedFrom: readCopies(sql, 'message', messageID),
    contextID,
  };
}

function readCopies(sql: Sql, holderType: 'message' | 'context', holderID: string): string[] {
  return sql
    .all(
      'SELECT copied_from FROM conversation_copies WHERE holder_type = ? AND holder_id = ?',
      holderType,
      holderID,
    )
    .flatMap((row) => {
      const copiedFrom = row['copied_from'];

      return typeof copiedFrom === 'string' ? [copiedFrom] : [];
    });
}
