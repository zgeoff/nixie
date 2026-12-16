import type { JsonObject } from '@heynixie/events';
import type { ConversationPlan, HistoryEvent, PlannedMessage } from './types.ts';

// The v1 thread of the conversation, the only thread whose turns become conversation messages.
export const CONVERSATION_THREAD = 'conversation';

// Each v1 message kind and the sealed field that holds its words.
const messageTextFields: ReadonlyMap<string, string> = new Map([
  ['owner_message', 'text'],
  ['model.reply', 'text'],
  ['task_message', 'body'],
]);

// The kinds whose sealed content the plan reads: the messages, the records of a report, and the
// voids that take a reply back.
export const OPENED_V1_KINDS: ReadonlySet<string> = new Set([
  ...messageTextFields.keys(),
  'task.run_report_requested',
  'task.run_ended',
  'model.reply_voided',
]);

// What v1 dropped from a thread whenever one of its records was forgotten: every transcript record
// and every summary (modules/sessions remove-session-copies).
const sessionKinds: ReadonlySet<string> = new Set([
  'model.transcript_opened',
  'model.input_added',
  'model.message',
  'model.request_ended',
  'model.session_summarized',
]);

// One message per v1 message on the conversation thread, in v1 order, with its history event's ID
// as its own. A reply that a void took back is no message, because v1 never showed it as one: it
// goes to the thread's one context with the session records, so any forget on the thread erases it.
export function collectConversationPlan(events: readonly HistoryEvent[]): ConversationPlan {
  const thread = events.filter((event) => event.thread === CONVERSATION_THREAD);
  const voided = collectVoidedSequences(thread);

  const isVoided = (event: HistoryEvent) =>
    event.v1Kind === 'model.reply' && voided.has(event.v1Sequence);

  const turns = thread.filter((event) => messageTextFields.has(event.v1Kind) && !isVoided(event));

  if (turns.length === 0) {
    return { contextID: null, sessionEventIDs: [], messages: [] };
  }

  const reports = collectReportEvents(events);

  const messages = turns.map((turn): PlannedMessage => ({
    messageID: turn.eventID,
    atMs: turn.atMs,
    actorID: turn.actorID,
    content:
      turn.content.kind === 'erased'
        ? { kind: 'erased', erasedAtMs: turn.content.erasedAtMs }
        : { kind: 'present', text: pickText(turn, turn.content.payload) },
    copiedFrom: [
      turn.eventID,
      ...(reports.get(pickReportID(turn) ?? '') ?? []).filter((id) => id !== turn.eventID),
    ],
  }));

  return {
    contextID: CONVERSATION_THREAD,
    sessionEventIDs: thread
      .filter((event) => sessionKinds.has(event.v1Kind) || isVoided(event))
      .map((event) => event.eventID),
    messages,
  };
}

// The v1 sequences of the replies that a void took back.
function collectVoidedSequences(events: readonly HistoryEvent[]): ReadonlySet<number> {
  return new Set(
    events.flatMap((event) => {
      if (event.v1Kind !== 'model.reply_voided' || event.content.kind === 'erased') {
        return [];
      }

      const replySequence = pickObject(event.content.payload?.['payload'])?.['replySequence'];

      return typeof replySequence === 'number' ? [replySequence] : [];
    }),
  );
}

function pickObject(value: unknown): JsonObject | null {
  return isJsonObject(value) ? value : null;
}

function isJsonObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// The records of each report, by report ID, as v1's list of report records finds them.
function collectReportEvents(events: readonly HistoryEvent[]): ReadonlyMap<string, string[]> {
  const reports = new Map<string, string[]>();

  for (const event of events) {
    const reportID = pickReportID(event);

    if (reportID !== null) {
      reports.set(reportID, [...(reports.get(reportID) ?? []), event.eventID]);
    }
  }

  return reports;
}

function pickReportID(event: HistoryEvent): string | null {
  if (event.content.kind === 'erased') {
    return null;
  }

  const plain = pickObject(event.content.payload?.['payload']);

  if (event.v1Kind === 'task_message') {
    const messageID = plain?.['messageID'];

    return plain?.['kind'] === 'report' && typeof messageID === 'string' ? messageID : null;
  }

  if (event.v1Kind === 'task.run_report_requested' || event.v1Kind === 'task.run_ended') {
    const reportID = plain?.['reportID'];

    return typeof reportID === 'string' ? reportID : null;
  }

  return null;
}

function pickText(turn: HistoryEvent, payload: JsonObject | null): string {
  const field = messageTextFields.get(turn.v1Kind) ?? '';
  const text = pickObject(payload?.['fields'])?.[field];

  if (typeof text !== 'string') {
    throw new TypeError(
      `v1 record ${String(turn.v1Sequence)} (${turn.v1Kind}) has no ${field} to import as a message`,
    );
  }

  return text;
}
