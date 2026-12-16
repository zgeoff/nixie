export const LOOP_KINDS = {
  input: 'loop.input',
  cursor: 'loop.cursor',
  context: 'loop.context',
  requestStarted: 'loop.request-started',
  message: 'loop.message',
  callInput: 'loop.call-input',
  callStarted: 'loop.call-started',
  callEnded: 'loop.call-ended',
  requestEnded: 'loop.request-ended',
  turnEnded: 'loop.turn-ended',
  compacted: 'loop.compacted',
  interrupt: 'loop.interrupt',
  settled: 'loop.settled',
  cleared: 'loop.cleared',
  renewed: 'loop.renewed',
  wake: 'loop.wake',
} as const;

export const THREAD_SUBJECT_TYPE = 'loop-thread';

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

export const DEFAULT_LOOP_SETTINGS = {
  everyMs: 500,
  contextWindow: 200_000,
  compactionThreshold: 0.8,
  summaryTokens: 2000,
  recentTokens: 20_000,
  maxRequestsPerTurn: 25,
  unansweredLimit: 3,
  retryDelayMs: 5000,
} as const;
