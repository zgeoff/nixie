import { CONVERSATION_FEATURE, POSTED_MESSAGE_TYPE } from '@heynixie/conversation/import';
import type { JsonObject } from '@heynixie/events';
import type { ImportRecord } from '@heynixie/events/import';
import {
  MESSAGE_SUBJECT_TYPE,
  TEXT_TYPE,
  THREAD_KINDS,
  THREAD_SUBJECT_TYPE,
} from '@heynixie/threads/import';
import type {
  DeliveredClear,
  OpenedClear,
  SaidClear,
  StepEndedClear,
  TakenClear,
} from '@heynixie/threads/import';
import { match } from 'ts-pattern';
import { COPIED_FROM_ROLE, EVENT_TARGET_TYPE } from './constants.ts';
import type { ConversationPlan, MessageFiles, PlannedMessage } from './types.ts';

interface BuildOptions {
  readonly systemID: string;

  // By message ID, for each message that brought any.
  readonly files: ReadonlyMap<string, MessageFiles>;
  readonly newID: () => string;
  readonly newShortID: () => string;
}

// How many messages one event takes, so no statement names too many.
const TAKEN_AT_ONCE = 1000;

// The conversation's thread first, then each message in v1 order behind the files it brought. A
// message v1 had forgotten imports as erased, at the time v1 forgot it. The thread has taken each
// one, so the first start answers nothing that v1 already did.
export function buildConversationEvents(
  plan: ConversationPlan,
  options: BuildOptions,
): ImportRecord[] {
  const threadID = plan.threadID;
  const [first] = plan.messages;
  const last = plan.messages.at(-1);

  if (threadID === null || first === undefined || last === undefined) {
    return [];
  }

  const buildThreadRecord = (kind: string, atMs: number, clear: JsonObject): ImportRecord => ({
    eventID: options.newID(),
    atMs,
    actorID: options.systemID,
    kind,
    subject: { type: THREAD_SUBJECT_TYPE, id: threadID },
    clear,
    content: { kind: 'present', payload: {} },
  });

  const openedClear = {
    feature: CONVERSATION_FEATURE,
    kind: CONVERSATION_FEATURE,
    cause: [],
    startedBy: null,
    withheld: [],
    inheritedUses: [],
  } satisfies OpenedClear;

  // It names v1's transcripts and summaries of the thread, so forgetting the thread forgets them.
  const opened: ImportRecord = {
    ...buildThreadRecord(THREAD_KINDS.opened, first.atMs, openedClear),
    references: plan.sessionEventIDs.map((eventID) => buildCopiedFrom(eventID)),
  };

  const messages = plan.messages.flatMap((message): ImportRecord[] => {
    const parts = pickMessageParts(message, threadID);
    const files = options.files.get(message.messageID);

    const delivered: ImportRecord = {
      eventID: options.newID(),
      atMs: message.atMs,
      actorID: message.actorID,
      kind: parts.kind,
      clear: parts.clear,
      subject: { type: MESSAGE_SUBJECT_TYPE, id: message.messageID },
      shortID: options.newShortID(),
      references: message.copiedFrom.map((eventID) => buildCopiedFrom(eventID)),
      content:
        message.content.kind === 'erased'
          ? message.content
          : {
              kind: 'present',
              payload: {
                ...parts.payload,
                value: {
                  text: message.content.text,
                  ...(message.content.pasted.length === 0
                    ? {}
                    : { pasted: message.content.pasted }),
                  ...(files === undefined ? {} : { fileIDs: [...files.fileIDs] }),
                },
              },
            },
    };

    return [...(files?.records ?? []), delivered];
  });

  const delivered = plan.messages
    .filter((message) => message.from !== 'assistant')
    .map((message) => message.messageID);

  const taken = delivered.flatMap((_messageID, index) => {
    if (index % TAKEN_AT_ONCE !== 0) {
      return [];
    }

    const clear = {
      messageIDs: delivered.slice(index, index + TAKEN_AT_ONCE),
    } satisfies TakenClear;

    return [buildThreadRecord(THREAD_KINDS.taken, last.atMs, clear)];
  });

  // A take leaves the thread in its step, which this ends.
  const endedClear = {
    nextAtMs: null,
    heardInterrupt: false,
    isTurnOpen: false,
  } satisfies StepEndedClear;

  const ended = buildThreadRecord(THREAD_KINDS.stepEnded, last.atMs, endedClear);

  return [opened, ...messages, ...taken, ended];
}

function buildCopiedFrom(eventID: string) {
  return { role: COPIED_FROM_ROLE, target: { type: EVENT_TARGET_TYPE, id: eventID } };
}

// The key digest of an imported delivery. No live delivery key fingerprints to it, so a later
// delivery is never taken for a repeat of an imported one.
const IMPORTED_KEY_PREFIX = 'imported/';

interface MessageParts {
  readonly kind: string;
  readonly clear: JsonObject;
  readonly payload: JsonObject;
}

// The sender a task's message arrives from, so an imported one has the same speaker as a live one.
const TASK_SENDER = 'tasks';

function pickMessageParts(message: PlannedMessage, threadID: string): MessageParts {
  const delivery = {
    threadID,
    keyDigest: `${IMPORTED_KEY_PREFIX}${message.messageID}`,
    wakes: false,
    wakesAtMs: 0,
    wakesInRow: 0,
    actionID: null,
    isHeld: false,
    isForUser: false,
  };

  return match(message.from)
    .returnType<MessageParts>()
    .with('assistant', () => ({
      kind: THREAD_KINDS.said,
      clear: { threadID, sender: CONVERSATION_FEATURE } satisfies SaidClear,
      payload: {},
    }))
    .with('user', () => ({
      kind: THREAD_KINDS.delivered,
      clear: {
        ...delivery,
        type: POSTED_MESSAGE_TYPE,
        sender: CONVERSATION_FEATURE,
        from: { kind: 'user', id: message.actorID, actionID: null },
      } satisfies DeliveredClear,
      payload: { type: POSTED_MESSAGE_TYPE, hasWords: true },
    }))
    .with('task', () => ({
      kind: THREAD_KINDS.delivered,
      clear: {
        ...delivery,
        type: TEXT_TYPE,
        sender: TASK_SENDER,
        from: { kind: 'feature', id: TASK_SENDER, actionID: null },
      } satisfies DeliveredClear,
      payload: { type: TEXT_TYPE },
    }))
    .exhaustive();
}
