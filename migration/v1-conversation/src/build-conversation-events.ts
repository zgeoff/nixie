import {
  CONTEXT_IMPORTED_KIND,
  CONTEXT_ROLE,
  CONTEXT_SUBJECT_TYPE,
  CONVERSATION_THREAD_ID,
  COPIED_FROM_ROLE,
  EVENT_TARGET_TYPE,
} from '@heynixie/conversation';
import type { ImportRecord } from '@heynixie/events/import';
import { MESSAGE_SUBJECT_TYPE, THREAD_KINDS, THREAD_SUBJECT_TYPE } from '@heynixie/threads/import';
import type { ConversationPlan, PlannedMessage } from './types.ts';

interface BuildOptions {
  readonly systemID: string;

  // What the assistant said is the thread's own words, and anyone else's a message to it.
  readonly assistantID: string;
  readonly newID: () => string;
  readonly newShortID: () => string;
}

const TAKEN_AT_ONCE = 500;

// The thread's context first, then each message in v1 order, each taking the next seq above the
// history. A message v1 had forgotten imports as erased, at the time v1 forgot it.
export function buildConversationEvents(
  plan: ConversationPlan,
  options: BuildOptions,
): ImportRecord[] {
  const contextID = plan.contextID;
  const last = plan.messages.at(-1);

  if (contextID === null || last === undefined) {
    return [];
  }

  const context = { type: CONTEXT_SUBJECT_TYPE, id: contextID };

  const contextRecord: ImportRecord = {
    eventID: options.newID(),
    atMs: last.atMs,
    actorID: options.systemID,
    kind: CONTEXT_IMPORTED_KIND,
    subject: context,
    references: plan.sessionEventIDs.map((eventID) => buildCopiedFrom(eventID)),
    content: { kind: 'present', payload: {} },
  };

  const messageRecords = plan.messages.map((message): ImportRecord => ({
    eventID: options.newID(),
    atMs: message.atMs,
    actorID: message.actorID,
    ...pickKindAndClear(message, options.assistantID),
    subject: { type: MESSAGE_SUBJECT_TYPE, id: message.messageID },
    shortID: options.newShortID(),
    references: [
      ...message.copiedFrom.map((eventID) => buildCopiedFrom(eventID)),
      { role: CONTEXT_ROLE, target: context },
    ],
    content:
      message.content.kind === 'erased'
        ? message.content
        : { kind: 'present', payload: { value: pickWords(message.content) } },
  }));

  // v1's model has read them all, so none of them starts a turn.
  const readRecords: ImportRecord[] = [];

  for (let start = 0; start < plan.messages.length; start += TAKEN_AT_ONCE) {
    const taken = plan.messages.slice(start, start + TAKEN_AT_ONCE);

    readRecords.push({
      eventID: options.newID(),
      atMs: last.atMs,
      actorID: options.systemID,
      kind: THREAD_KINDS.taken,
      subject: { type: THREAD_SUBJECT_TYPE, id: CONVERSATION_THREAD_ID },
      clear: { messageIDs: taken.map((message) => message.messageID), exchange: 0 },
      content: { kind: 'present', payload: {} },
    });
  }

  return [contextRecord, ...messageRecords, ...readRecords];
}

function buildCopiedFrom(eventID: string) {
  return { role: COPIED_FROM_ROLE, target: { type: EVENT_TARGET_TYPE, id: eventID } };
}

const CONVERSATION_FEATURE = 'conversation';

function pickKindAndClear(message: PlannedMessage, assistantID: string) {
  if (message.sender === null && message.actorID === assistantID) {
    return {
      kind: THREAD_KINDS.said,
      clear: { threadID: CONVERSATION_THREAD_ID, sender: CONVERSATION_FEATURE },
    };
  }

  const sender = message.sender ?? CONVERSATION_FEATURE;

  return {
    kind: THREAD_KINDS.delivered,
    clear: {
      threadID: CONVERSATION_THREAD_ID,
      type: message.sender === null ? 'threads.text' : `${sender}.reported`,
      sender,

      // No live key starts so, so a later message is never taken for a repeat of an imported one.
      key: `imported/${message.messageID}`,
      from:
        message.sender === null
          ? { kind: 'user', id: message.actorID, actionID: null }
          : { kind: 'feature', id: sender, actionID: null },
      wakes: false,
      wakesAtMs: 0,
      asks: false,
      answers: null,
      exchange: 0,
      actionID: null,
      isHeld: false,
      isForUser: false,
    },
  };
}

function pickWords(content: Extract<PlannedMessage['content'], { kind: 'present' }>) {
  return {
    text: content.text,
    files: [],
    ...(content.sessionLabel === undefined ? {} : { session: content.sessionLabel }),
    ...(content.zone === undefined ? {} : { zone: content.zone }),
  };
}
