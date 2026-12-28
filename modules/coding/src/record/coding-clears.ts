import { z } from 'zod';
import { CODING_KINDS, WATCHED_EVENTS } from '../constants.ts';

const sessionState = z.enum(['running', 'waiting', 'idle', 'ended', 'gone']);
const watched = z.array(z.enum(WATCHED_EVENTS));
const nothing = z.object({});

// What each event of coding keeps in the clear: IDs, places, times and states, and never words.
export const CODING_CLEARS = {
  [CODING_KINDS.connected]: z.object({
    url: z.string(),
    origin: z.string(),
    within: z.string().nullable(),
    targets: z.array(z.string()),
    agent: z.string().nullable(),
    principal: z.string(),
    keyRef: z.string(),
    connectedBy: z.string(),
  }),
  [CODING_KINDS.disconnected]: nothing,

  // Null once the service took the key again.
  [CODING_KINDS.keyRefused]: z.object({ reason: z.string().nullable() }),

  // Only nixie's own place, which changes nothing the user sees, so clients ignore it as they ignore a
  // routine read. An older event lacks the mark.
  [CODING_KINDS.trailRead]: z.object({
    cursor: z.string(),
    routine: z.literal(true).exactOptional(),
  }),
  [CODING_KINDS.found]: z.object({
    externalID: z.string(),
    target: z.string(),
    state: sessionState,
  }),
  [CODING_KINDS.startBegan]: z.object({
    actionID: z.string(),
    threadID: z.string().nullable(),
    target: z.string(),
    agent: z.string().nullable(),
    model: z.string().nullable(),
    watched,
  }),

  // Null once the service refused the start that the place was for.
  [CODING_KINDS.startTried]: z.object({ cursor: z.string().nullable() }),
  [CODING_KINDS.startFailed]: nothing,
  [CODING_KINDS.bound]: z.object({
    externalID: z.string(),
    how: z.enum(['started', 'joined']),
    state: sessionState,
    target: z.string(),
    threadID: z.string().nullable(),
    watched,
    cursor: z.string(),
  }),
  [CODING_KINDS.caughtUp]: nothing,
  [CODING_KINDS.happened]: z.object({
    what: z.enum([
      ...sessionState.options,
      'progress',
      'blocked',
      'decision',
      'answered',
      'unanswered',
    ]),
    atMs: z.int(),
    eventKey: z.string().nullable(),
    messageRef: z.string().nullable(),
    hasQuestion: z.boolean(),
    isHeard: z.boolean(),
    wakes: z.boolean(),
  }),
  [CODING_KINDS.told]: z.object({
    eventID: z.string(),
    messageRef: z.string().nullable(),

    // Null when nobody was left to hear it.
    threadID: z.string().nullable(),

    // The count after this wake, or null for a message that asked for none.
    rounds: z.object({ count: z.int(), messageID: z.string().nullable() }).nullable(),
  }),
  [CODING_KINDS.watchSet]: z.object({ watched }),

  // What a send types, says or keeps, which its intent names by this event. A forget of the session
  // erases it here, and an intent would keep it.
  [CODING_KINDS.wordsKept]: nothing,

  // threadID is null for you, here and below.
  [CODING_KINDS.steered]: z.object({ threadID: z.string().nullable() }),
  [CODING_KINDS.answerDue]: z.object({
    actionID: z.string(),
    threadID: z.string().nullable(),

    // The event that keeps the text. An older event names none, so the history can't show its text.
    wordsID: z.string().exactOptional(),
  }),
  [CODING_KINDS.messageSent]: z.object({
    actionID: z.string(),
    threadID: z.string().nullable(),
    messageRef: z.string(),
  }),

  // No answer can come. state says whether the message itself reached the session: sent when you said
  // so, and unsure when nobody knows.
  [CODING_KINDS.messageFailed]: z.object({
    actionID: z.string(),
    state: z.enum(['sent', 'failed', 'unsure']).exactOptional(),
  }),
  [CODING_KINDS.stopWanted]: nothing,
  [CODING_KINDS.ended]: z.object({ reason: z.enum(['ended', 'stopped']) }),
  [CODING_KINDS.letGo]: z.object({ reason: z.enum(['stopped', 'disconnected']) }),
  [CODING_KINDS.lost]: nothing,
  [CODING_KINDS.closed]: nothing,
} as const;
