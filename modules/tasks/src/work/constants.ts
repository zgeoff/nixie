export const TASK_KINDS = {
  created: 'tasks.created',
  runOpened: 'tasks.run-opened',
  replied: 'tasks.replied',
  runEnded: 'tasks.run-ended',
  ending: 'tasks.ending',
  ended: 'tasks.ended',
  skipped: 'tasks.skipped',
  waitBroken: 'tasks.wait-broken',
  waitSet: 'tasks.wait-set',
  woken: 'tasks.woken',
  metered: 'tasks.metered',
  limitReached: 'tasks.limit-reached',
  limitsRaised: 'tasks.limits-raised',
  toolGone: 'tasks.tool-gone',
  transcriptErased: 'tasks.transcript-erased',
} as const;

// Why a run at its limit is held, beside any hold of the user's on the task itself.
export const LIMIT_HOLD_REASON = 'limit';

// Operations every task keeps, whatever its actions name: those of time and of tasks, the kernel's own
// that takes back a question, and the agent's that reads back what the task's own tools returned.
export const KEPT_AREAS = ['time', 'tasks', 'kernel.withdraw', 'agent.read-results'] as const;

// A task that ends itself, which only an ongoing one does.
export const END_TASK_OPERATION = 'tasks.end';

// How often a run held for want of a price looks for one.
export const PRICES_EVERY_MS = 60_000;

// How often the transcripts of ended threads are erased.
export const CLEANUP_EVERY_MS = 5000;
export const THREAD_SUBJECT_TYPE = 'threads.thread';
