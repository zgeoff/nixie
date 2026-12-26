import type { Unseen } from '@heynixie/v1-import/extension';
import { collectMessageFiles } from './files/collect-message-files.ts';
import { pickObject } from './pick-object.ts';
import { pickPastedSpans } from './pick-pasted-spans.ts';
import type { ConversationPlan, HistoryEvent, PlannedMessage } from './types.ts';

// The v1 thread of the conversation, the only thread whose turns become conversation messages.
const CONVERSATION_THREAD = 'conversation';

interface MessageKind {
  // The sealed field that holds the message's words.
  readonly textField: string;
  readonly from: PlannedMessage['from'];
}

const MESSAGE_KINDS: ReadonlyMap<string, MessageKind> = new Map([
  ['owner_message', { textField: 'text', from: 'user' }],
  ['model.reply', { textField: 'text', from: 'assistant' }],
  ['task_message', { textField: 'body', from: 'task' }],
]);

// The kinds whose sealed content the plan reads: the messages, the records of a report, and the
// voids that take a reply back.
export const OPENED_V1_KINDS: ReadonlySet<string> = new Set([
  ...MESSAGE_KINDS.keys(),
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
// goes with the thread's session records, and its content is never read.
export function collectConversationPlan(events: readonly HistoryEvent[]): ConversationPlan {
  const thread = events.filter((event) => event.thread === CONVERSATION_THREAD);
  const voided = collectVoidedSequences(thread);

  const isVoided = (event: HistoryEvent) =>
    event.v1Kind === 'model.reply' && voided.has(event.v1Sequence);

  const turns = thread.filter((event) => MESSAGE_KINDS.has(event.v1Kind) && !isVoided(event));

  if (turns.length === 0) {
    return {
      threadID: null,
      sessionEventIDs: [],
      messages: [],
      damaged: [],
      unseen: [],
      unseenAttachments: 0,
    };
  }

  const reports = collectReportEvents(events);
  const planned = turns.map((turn) => ({ turn, content: pickContent(turn) }));

  const messages = planned.flatMap((entry): PlannedMessage[] =>
    entry.content === null
      ? []
      : [
          {
            messageID: entry.turn.eventID,
            atMs: entry.turn.atMs,
            actorID: entry.turn.actorID,
            from: MESSAGE_KINDS.get(entry.turn.v1Kind)?.from ?? 'user',
            content: entry.content,
            copiedFrom: [
              entry.turn.eventID,
              ...(reports.get(pickReportID(entry.turn) ?? '') ?? []).filter(
                (id) => id !== entry.turn.eventID,
              ),
            ],
          },
        ],
  );

  return {
    threadID: CONVERSATION_THREAD,
    sessionEventIDs: thread
      .filter((event) => sessionKinds.has(event.v1Kind) || isVoided(event))
      .map((event) => event.eventID),
    messages,
    damaged: planned
      .filter((entry) => entry.content === null)
      .map((entry) => describeDamage(entry.turn)),
    unseen: planned.flatMap((entry) => collectUnseen(entry.turn, entry.content)),
    unseenAttachments: planned.reduce(
      (total, entry) => total + countUnseen(entry.turn, entry.content),
      0,
    ),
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

// A message's content, or null for a readable message whose sealed content holds no words field.
function pickContent(turn: HistoryEvent): PlannedMessage['content'] | null {
  if (turn.content.kind === 'erased') {
    return {
      kind: 'erased',
      erasedAtMs: turn.content.erasedAtMs,
      keyGone: turn.content.keyGone,
    };
  }

  const kind = MESSAGE_KINDS.get(turn.v1Kind);
  const fields = pickObject(turn.content.payload?.['fields']);
  const text = fields?.[kind?.textField ?? ''];

  if (typeof text !== 'string') {
    return null;
  }

  // v1 took files and pasted text only in a message from its owner.
  return kind?.from === 'user'
    ? {
        kind: 'present',
        text,
        pasted: pickPastedSpans(text, fields?.['spans']),
        files: collectMessageFiles(turn.content.payload, turn.attachments),
      }
    : { kind: 'present', text, pasted: [], files: [] };
}

function describeDamage(turn: HistoryEvent): string {
  const field = MESSAGE_KINDS.get(turn.v1Kind)?.textField ?? '';

  return `v1 record ${String(turn.v1Sequence)} (${turn.v1Kind}) has no ${field} to import as a message. Restore the v1 data from a backup taken by v1, and import again.`;
}

function collectUnseen(turn: HistoryEvent, content: PlannedMessage['content'] | null): Unseen[] {
  const count = countUnseen(turn, content);

  if (count === 0) {
    return [];
  }

  return [
    {
      what: `v1 message ${String(turn.v1Sequence)}`,
      detail:
        count === 1
          ? 'v1 recorded no known type for 1 attachment and never showed it, so it stays only in imported history, where no read shows it'
          : `v1 recorded no known type for ${String(count)} attachments and never showed them, so they stay only in imported history, where no read shows them`,
    },
  ];
}

function countUnseen(turn: HistoryEvent, content: PlannedMessage['content'] | null): number {
  return content?.kind === 'present' ? turn.attachments - content.files.length : 0;
}
