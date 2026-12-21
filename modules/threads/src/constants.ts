// The service key, which is also the owner of the threads' tables and events.
export const THREADS_SERVICE = 'threads';

// The subject of a thread, which is in the cause of each action the thread makes.
export const THREAD_SUBJECT_TYPE = 'threads.thread';
export const MESSAGE_SUBJECT_TYPE = 'threads.message';
export const WAIT_SUBJECT_TYPE = 'threads.wait';

export const WAIT_KINDS = {
  set: 'threads.wait-set',
  heard: 'threads.wait-heard',
  gone: 'threads.wait-gone',
  broken: 'threads.wait-broken',
  ended: 'threads.wait-ended',
} as const;

// The service's own notice that threads woke each other more times in a row than the limit allows.
export const WAKE_LIMIT_REACHED_TYPE = 'threads.wakeLimitReached';

export const THREAD_KINDS = {
  opened: 'threads.opened',
  runBegan: 'threads.run-began',
  finished: 'threads.finished',
  delivered: 'threads.delivered',
  said: 'threads.said',
  awaited: 'threads.awaited',
  stepWoken: 'threads.step-woken',
  taken: 'threads.taken',
  dropped: 'threads.dropped',
  stepEnded: 'threads.step-ended',
  interrupted: 'threads.interrupted',
} as const;
