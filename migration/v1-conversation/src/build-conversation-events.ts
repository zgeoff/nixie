import {
  CONTEXT_IMPORTED_KIND,
  CONTEXT_ROLE,
  CONTEXT_SUBJECT_TYPE,
  COPIED_FROM_ROLE,
  EVENT_TARGET_TYPE,
  MESSAGE_SUBJECT_TYPE,
  POSTED_KIND,
  RECEIVED_KIND,
} from '@heynixie/conversation';
import type { ImportRecord } from '@heynixie/events/import';
import type { ConversationPlan, PlannedMessage } from './types.ts';

interface BuildOptions {
  readonly systemID: string;
  readonly newID: () => string;
  readonly newShortID: () => string;
}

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
    ...pickKindAndClear(message),
    subject: { type: MESSAGE_SUBJECT_TYPE, id: message.messageID },
    shortID: options.newShortID(),
    references: [
      ...message.copiedFrom.map((eventID) => buildCopiedFrom(eventID)),
      { role: CONTEXT_ROLE, target: context },
    ],
    content:
      message.content.kind === 'erased'
        ? message.content
        : { kind: 'present', payload: pickWords(message.content) },
  }));

  return [contextRecord, ...messageRecords];
}

function buildCopiedFrom(eventID: string) {
  return { role: COPIED_FROM_ROLE, target: { type: EVENT_TARGET_TYPE, id: eventID } };
}

// The key digest of an imported delivery. No live delivery key fingerprints to it, so a later
// delivery is never taken for a repeat of an imported one.
const IMPORTED_KEY_PREFIX = 'imported/';

function pickKindAndClear(message: PlannedMessage) {
  if (message.sender === null) {
    return { kind: POSTED_KIND, clear: {} };
  }

  return {
    kind: RECEIVED_KIND,
    clear: { sender: message.sender, keyDigest: `${IMPORTED_KEY_PREFIX}${message.messageID}` },
  };
}

function pickWords(content: Extract<PlannedMessage['content'], { kind: 'present' }>) {
  return {
    text: content.text,
    ...(content.sessionLabel === undefined ? {} : { sessionLabel: content.sessionLabel }),
  };
}
