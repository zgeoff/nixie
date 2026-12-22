export const LOOP_KINDS = {
  input: 'agent.input',
  cursor: 'agent.cursor',
  context: 'agent.context',
  headsUp: 'agent.heads-up',
  requestStarted: 'agent.request-started',
  message: 'agent.message',
  callInput: 'agent.call-input',
  callStarted: 'agent.call-started',
  callEnded: 'agent.call-ended',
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

// The type of a message that tells of something that happened outside the thread. It reads as a line
// of the turn's news.
export const EVENTS_TYPE = 'events';

// The loop's own tool, which ends a turn with nothing sent. The loop runs it, never an operation.
export const SILENT_END_TOOL = {
  name: 'turn_end_silently',
  description:
    'Ends this turn with nothing sent: no reply and no message. Use it when only a wake, a ' +
    "task's message or a delivered notice woke you and nothing needs saying, in place of a " +
    'reply that only says so. Call it last, and write nothing after it. When this turn holds a ' +
    'message from the owner, it refuses, and you reply.',
  inputSchema: { type: 'object', properties: {}, additionalProperties: false },
} as const;

export const UNKNOWN_RESULT_TEXT =
  'This call was cut off before its result was recorded, so it may or may not have run. Check before you call it again.';

// What the kernel says of an action that a restart cut, word for word, so the loop tells it from any
// other failure.
export const CUT_ACTION_TEXT =
  'This call was interrupted, and nixie does not know whether it ran. Check before you call.';

// What the model reads in place of a result that quoted something forgotten.
export const FORGOTTEN_RESULT_TEXT = '(This result was forgotten.)';

// What the kernel says of an action whose result it no longer holds, word for word.
export const LOST_RESULT_TEXTS = [
  'the record of this action was forgotten',
  'the result of this action expired: it is old enough that it was removed, which is no error',
  'nixie keeps no result of this action',
  'the record of this action is missing',
  'the record of this action is damaged',
] as const;

export const DEFAULT_LOOP_SETTINGS = {
  everyMs: 60_000,
  backOffMs: 500,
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
} as const;
