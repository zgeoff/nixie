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
} as const;

export const THREAD_SUBJECT_TYPE = 'loop-thread';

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
