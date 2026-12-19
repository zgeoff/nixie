export const THREADS_SERVICE = 'threads';

// The subject of a thread, which is in the cause of each action the thread makes.
export const THREAD_SUBJECT_TYPE = 'threads.thread';
export const MESSAGE_SUBJECT_TYPE = 'threads.message';

// The first letter of each message's short ID, which an import gives the messages it writes.
export const MESSAGE_SHORT_ID_PREFIX = 'm';
export const RULE_SUBJECT_TYPE = 'threads.rule';
export const WAIT_SUBJECT_TYPE = 'threads.wait';

export const THREAD_KINDS = {
  opened: 'threads.opened',
  runBegan: 'threads.run-began',
  runEnded: 'threads.run-ended',
  delivered: 'threads.delivered',
  said: 'threads.said',
  awaited: 'threads.awaited',
  taken: 'threads.taken',
  dropped: 'threads.dropped',
  stepEnded: 'threads.step-ended',
  interrupted: 'threads.interrupted',
} as const;

export const RULE_KINDS = {
  set: 'threads.rule-set',
  cancelled: 'threads.rule-cancelled',
  woke: 'threads.rule-woke',
} as const;

export const WAIT_KINDS = {
  set: 'threads.wait-set',
  woke: 'threads.wait-woke',
  ended: 'threads.wait-ended',
} as const;
