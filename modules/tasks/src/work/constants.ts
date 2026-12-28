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
  toolGone: 'tasks.tool-gone',
  transcriptErased: 'tasks.transcript-erased',
  asked: 'tasks.asked',
  askClosed: 'tasks.ask-closed',
  messageKept: 'tasks.message-kept',
  modelTaken: 'tasks.model-taken',
} as const;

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
export const CREATE_TASK_OPERATION = 'tasks.create';

// Reads the caller's own proposals, and those it was allowed to inspect.
export const LIST_PROPOSALS_OPERATION = 'tasks.questions';

// The operations of tasks that a task gets only when its list has them written out in full, because each
// lets it act on other tasks. No area holds them, and neither does everything a task may use.
export const NAMED_ONLY_OPERATIONS = [CREATE_TASK_OPERATION, 'tasks.stop'] as const;

// What always asks: a task that writes the assistant's own notes.
export const OWN_NOTES_EFFECT = 'tasks.give-own-note';

// A start that came more than a minute after it was due is late.
export const LATE_MS = 60_000;

// How often a run whose model is gone looks for the one that its task has now.
export const MODELS_EVERY_MS = 60_000;

// How often to look for a run whose last wait lapsed, because a lapse writes no event to wake on.
export const SPENT_RUNS_EVERY_MS = 60_000;

// How often the transcripts of ended threads are erased.
export const CLEANUP_EVERY_MS = 5000;
