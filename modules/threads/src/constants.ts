// The service key, which is also the owner of the threads' tables and events.
export const THREADS_SERVICE = 'threads';

// The subject of a thread, which is in the cause of each action the thread makes.
export const THREAD_SUBJECT_TYPE = 'threads.thread';
export const MESSAGE_SUBJECT_TYPE = 'threads.message';

// The first letters of each message's short ID.
export const MESSAGE_SHORT_ID_PREFIX = 'msg';
export const WAIT_SUBJECT_TYPE = 'threads.wait';
export const RESTORE_SUBJECT_TYPE = 'threads.restore';

// The type of words, which every feature may deliver and every thread says.
export const TEXT_TYPE = 'threads.text';

// A message in a page of the record shows this many characters at most, and a reader opens the rest
// by its ID.
export const RECORD_CUT_AT = 2000;

// The most bytes a page of the record holds as JSON, so a page fits in one result that a model
// reads whole, with room for the rest of the result.
export const RECORD_PAGE_BYTES = 20_000;

// How long a wait past its end still hears news from before it, since a source may look late.
export const ENDED_WAIT_KEPT_MS = 7 * 24 * 60 * 60 * 1000;

// The end of a wait that is over and stays only until its source is back to hear so. No news is from
// before it, and nobody gives a wait this end.
export const OVER_UNTIL_MS = Number.MIN_SAFE_INTEGER;

// The end that an older release gave a forgotten wait whose source had heard so already. Nobody is
// left to tell of it.
export const UNTOLD_UNTIL_MS = Number.MIN_SAFE_INTEGER + 1;

export const WAIT_KINDS = {
  set: 'threads.wait-set',
  heard: 'threads.wait-heard',
  gone: 'threads.wait-gone',
  broken: 'threads.wait-broken',
  untilSet: 'threads.wait-until-set',
  imported: 'threads.wait-imported',
  ended: 'threads.wait-ended',
} as const;

// Whoever may ask for it may stop, skip or move any wait that threads.list-waits shows.
export const STOP_WAIT_OPERATION = 'threads.stop-wait';

// The service's own notice that a wait of the thread can no longer fire.
export const WAIT_BROKEN_TYPE = 'threads.wait-broken';

// The service's own notice that threads woke each other more times in a row than the limit allows.
export const WAKE_LIMIT_REACHED_TYPE = 'threads.wakeLimitReached';

export const THREAD_KINDS = {
  opened: 'threads.opened',
  imported: 'threads.inbox-imported',
  runBegan: 'threads.run-began',
  finished: 'threads.finished',
  delivered: 'threads.delivered',
  said: 'threads.said',
  heard: 'threads.heard',
  awaited: 'threads.awaited',
  stepWoken: 'threads.step-woken',
  taken: 'threads.taken',
  dropped: 'threads.dropped',
  stepEnded: 'threads.step-ended',
  interrupted: 'threads.interrupted',
  actionCounted: 'threads.action-counted',
  actionSettled: 'threads.action-settled',
  restored: 'threads.restored',
} as const;
