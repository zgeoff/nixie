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
} as const;

export const LOOP_THREAD_TYPE = 'agent.thread';

// A kept copy of one model request.
export const LOOP_REQUEST_TYPE = 'agent.request';
export const REQUEST_COPIED = 'agent.request-copied';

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

// v1's limit for a model that states none: 100 pictures, and 24 MiB of them in base64, which leaves
// room for the transcript's words in one frame to the guest.
export const DEFAULT_PICTURE_LIMIT = { count: 100, bytes: 25_165_824 } as const;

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
