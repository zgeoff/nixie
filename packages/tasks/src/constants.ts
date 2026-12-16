export const TASK_EVENT_KINDS = [
  'tasks.started',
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
  'tasks.unscheduled',
  'tasks.messaged',
  'tasks.limited',
  'tasks.read',
] as const;

export const TASK_SUBJECT_TYPE = 'task';
export const JOB_SUBJECT_TYPE = 'task-job';

// The marker a forget leaves while a turn of the forgotten task may still write. It holds IDs only,
// so no forget erases it.
export const FORGET_SUBJECT_TYPE = 'task-forget';

// The scheduling topic of a job's timers, and the start of each timer key.
export const TIMER_TOPIC = 'tasks';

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

// v1 checked the idle clock on each 20-second tick of its schedule source.
export const IDLE_CLOCK_EVERY_MS = 20_000;

// The line v1 added to the main thread's system prompt while the idle clock is on.
export const IDLE_CLOCK_PROMPT = 'The clock occasionally wakes you when nothing else has.';
export const MAX_NAME_CHARACTERS = 120;
export const MAX_BRIEF_CHARACTERS = 20_000;
