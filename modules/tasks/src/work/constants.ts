export const TASK_KINDS = {
  created: 'tasks.created',
  changed: 'tasks.changed',
  undone: 'tasks.undone',
  runOpened: 'tasks.run-opened',
  replied: 'tasks.replied',
  reported: 'tasks.reported',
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
  asked: 'tasks.asked',
  askClosed: 'tasks.ask-closed',
  messageKept: 'tasks.message-kept',
  messageUnwoken: 'tasks.message-unwoken',
  modelTaken: 'tasks.model-taken',
  cardSet: 'tasks.card-set',
  runRenewed: 'tasks.run-renewed',
  changeWaits: 'tasks.change-waits',
  changeDropped: 'tasks.change-dropped',
  starterFreed: 'tasks.starter-freed',
} as const;

// Why a run at its limit is held, beside any hold of the user's on the task itself.
export const LIMIT_HOLD_REASON = 'limit';

// Why a run waits that would start before the user answered the card for its task.
export const CARD_HOLD_REASON = 'card';

// A task that ends itself, which only an ongoing one does.
export const END_TASK_OPERATION = 'tasks.end';

// The operations every task keeps, whatever its actions name, so none is a choice of its own: how it
// writes to others and ends itself, the kernel's own that takes back a question, and the agent's that
// reads back what the task's own tools returned.
export const KEPT_OPERATIONS = [
  'tasks.send',
  END_TASK_OPERATION,
  'kernel.withdraw',
  'agent.read-results',
] as const;

// What every task keeps: those operations, and all of time.
export const KEPT_AREAS = ['time', ...KEPT_OPERATIONS] as const;

// The operation that finds the ID of another task to message.
export const LIST_TASKS_OPERATION = 'tasks.list';

// The operations of tasks that a task gets only when its list has them written out in full, because each
// lets it act on other tasks. No area holds them, and neither does everything a task may use.
export const NAMED_ONLY_OPERATIONS = ['tasks.create', 'tasks.stop'] as const;

// The effects that always ask: a model that the user marked to ask first, and a task that writes the
// assistant's own notes.
export const GUARDED_MODEL_EFFECT = 'tasks.use-guarded-model';
export const OWN_NOTES_EFFECT = 'tasks.give-own-note';

// A start that came more than a minute after it was due is late.
export const LATE_MS = 60_000;

// How often a run held for want of a price looks for one.
export const PRICES_EVERY_MS = 60_000;

// How often the transcripts of ended threads are erased.
export const CLEANUP_EVERY_MS = 5000;
