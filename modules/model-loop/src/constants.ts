export const LOOP_KINDS = {
  input: 'loop.input',
  cursor: 'loop.cursor',
  context: 'loop.context',
  headsUp: 'loop.heads-up',
  requestStarted: 'loop.request-started',
  message: 'loop.message',
  callInput: 'loop.call-input',
  callStarted: 'loop.call-started',
  callEnded: 'loop.call-ended',
  requestEnded: 'loop.request-ended',
  turnEnded: 'loop.turn-ended',
  compacted: 'loop.compacted',
  interrupt: 'loop.interrupt',
  limited: 'loop.limited',
  cleared: 'loop.cleared',
  renewed: 'loop.renewed',
  wake: 'loop.wake',
} as const;

export const LOOP_THREAD_TYPE = 'loop.thread';

// A kept copy of one model request.
export const LOOP_REQUEST_TYPE = 'loop.request';
export const REQUEST_COPIED = 'loop.request-copied';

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

export const DEFAULT_LOOP_SETTINGS = {
  everyMs: 60_000,
  backOffMs: 500,
  contextWindow: 200_000,
  compactionThreshold: 0.8,
  headsUp: 0.7,
  summaryTokens: 2000,
  recentTokens: 20_000,
  maxRequestsPerTurn: 100,
  unansweredLimit: 3,
  retryDelayMs: 30_000,
  maxRetryDelayMs: 300_000,
} as const;
