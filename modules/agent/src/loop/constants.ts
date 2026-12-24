import { TOOL_SEARCH_NAME } from '../constants.ts';

export const LOOP_KINDS = {
  opened: 'agent.opened',
  input: 'agent.input',
  cursor: 'agent.cursor',
  context: 'agent.context',
  headsUp: 'agent.heads-up',
  requestStarted: 'agent.request-started',
  message: 'agent.message',
  toolUseInput: 'agent.tool-use-input',
  toolUseStarted: 'agent.tool-use-started',
  toolUseEnded: 'agent.tool-use-ended',
  requestEnded: 'agent.request-ended',
  turnEnded: 'agent.turn-ended',
  compacted: 'agent.compacted',
  interrupt: 'agent.interrupt',
  limited: 'agent.limited',
  cleared: 'agent.cleared',
  renewed: 'agent.renewed',
  wake: 'agent.wake',
  news: 'agent.news',
  taskState: 'agent.task-state',
} as const;

// Ties a tool use to the action it began. It is about the use and not the thread, so no transcript
// holds it.
export const TOOL_USE_ACTED = 'agent.tool-use-acted';

// The type of a message that tells of something that happened outside the thread. It reads as a line
// of the turn's news.
export const EVENTS_TYPE = 'events';

// The loop's own tool, which ends a turn with nothing sent. The loop runs it, never an operation.
export const SILENT_END_NAME = 'turn_end_silently';

// The tools that come with a thread, whose names reach nothing else.
export const OWN_TOOL_NAMES: ReadonlySet<string> = new Set([TOOL_SEARCH_NAME, SILENT_END_NAME]);

// What the kernel says of an action that a restart cut, word for word, so the loop tells it from any
// other failure.
export const CUT_ACTION_TEXT =
  "This call was interrupted, and nixie doesn't know whether it ran. Check before you do it again.";

// Those words, and the ones that a store of an earlier version keeps.
export const CUT_ACTION_TEXTS = [
  CUT_ACTION_TEXT,
  'This call was interrupted, and nixie does not know whether it ran. Check before you call.',
] as const;

// What the model reads in place of a result that quoted something forgotten.
export const FORGOTTEN_RESULT_TEXT = '(This result was forgotten.)';

// What the kernel says of an action whose result it no longer holds, word for word.
export const LOST_RESULT_TEXTS = [
  'the record of this action was forgotten',
  'the result of this action expired: it is old enough that it was removed, which is no error',
  'the record of this action is missing',
  'the record of this action is damaged',
] as const;

const MIB = 1024 * 1024;

// The types that a request carries as a picture.
export const PICTURE_TYPES: ReadonlySet<string> = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
]);

// The copy of a picture that a request carries.
export const PICTURE_FIT = { longEdge: 1568, maxBytes: 5 * MIB } as const;

// What one request carries for a model that names no limit of its own.
export const DEFAULT_PICTURE_LIMIT = { count: 100, bytes: 24 * MIB } as const;

export const DEFAULT_LOOP_SETTINGS = {
  minRecheckMs: 500,
  maxRecheckMs: 60_000,
  contextWindow: 200_000,
  compactionThreshold: 0.8,
  headsUp: 0.7,
  summaryTokens: 2000,
  recentTokens: 20_000,
  rebuildTokens: 30_000,
  maxRequestsPerTurn: 100,
  unansweredLimit: 3,
  retryDelayMs: 30_000,
  maxRetryDelayMs: 300_000,
  silentAfterMs: 15 * 60_000,
} as const;
