export const TASK_EVENT_KINDS = [
  'tasks.started',
  'tasks.run-opened',
  'tasks.replied',
  'tasks.ended',
  'tasks.cleaned',
  'tasks.cleanup-due',
  'tasks.rested',
  'tasks.forgotten',
  'tasks.forget-ready',
  'tasks.forget-settled',
  'tasks.scheduled',
  'tasks.fired',
  'tasks.skipped',
  'tasks.queued',
  'tasks.waited',
  'tasks.rearmed',
  'tasks.unscheduled',
  'tasks.messaged',
  'tasks.delivered',
  'tasks.limited',
  'tasks.read',
  'tasks.metered',
  'tasks.limit-reached',
  'tasks.limits-raised',
] as const;

export const TASK_SUBJECT_TYPE = 'tasks.task';
export const JOB_SUBJECT_TYPE = 'tasks.job';

// One run: a started task's only run, or one fire of a job. Every call of the run names it in its
// cause, and a stop revokes it alone, so a job's next run acts with a fresh capability.
export const RUN_SUBJECT_TYPE = 'tasks.run';

// The scheduling topic of a job's timers, and the start of each timer key.
export const TASKS_TIMER_TOPIC = 'tasks';

// v1's shortest gap between 2 fires of a task's schedule.
export const MIN_GAP_MINUTES = 5;

// The sender name a report reaches the main thread under.
export const TASK_SENDER = 'tasks';

// The ID a message names the main thread by, beside the IDs of tasks.
export const CONVERSATION_ID = 'conversation';

// v1's default: how many messages may pass between tasks and the main thread before one waits for
// the owner. A message the owner writes starts the count again, and so does a job's fire.
export const DEFAULT_HOP_LIMIT = 20;
export const MAX_MESSAGE_CHARACTERS = 8000;
export const DEFAULT_SLOTS = 2;
export const DEFAULT_CLEANUP_EVERY_MS = 5000;

// v1 read its schedules again on each 20-second tick of its schedule source.
export const ZONE_CHECK_EVERY_MS = 20_000;
export const MAX_NAME_CHARACTERS = 120;
export const MAX_BRIEF_CHARACTERS = 20_000;

// A task's own message operation, which every task's capability reaches beside its tools.
export const TASK_MESSAGE_OPERATION = 'tasks.send';

// The kernel's operation that takes back a question, which every task's capability reaches too, so
// a task can withdraw what it asked.
export const TASK_WITHDRAW_OPERATION = 'kernel.withdraw';

// What each kind of tasks operation does, for the policy.
export const CHANGES_TASKS = {
  changesData: true,
  undoable: false,
  destinations: [],
  widensAccess: false,
} as const;

export const READS_TASKS = {
  changesData: false,
  undoable: true,
  destinations: [],
  widensAccess: false,
} as const;
