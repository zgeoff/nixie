export const TASK_EVENT_KINDS = [
  'tasks.started',
  'tasks.replied',
  'tasks.ended',
  'tasks.cleaned',
  'tasks.cleanup-due',
  'tasks.scheduled',
  'tasks.fired',
  'tasks.skipped',
  'tasks.waited',
  'tasks.unscheduled',
] as const;

export const TASK_SUBJECT_TYPE = 'task';
export const JOB_SUBJECT_TYPE = 'task-job';

// The scheduling topic of a job's timers, and the start of each timer key.
export const TIMER_TOPIC = 'tasks';

// v1's shortest gap between 2 fires of a task's schedule.
export const MIN_GAP_MINUTES = 5;

// The sender name a report reaches the main thread under.
export const TASK_SENDER = 'tasks';
export const DEFAULT_SLOTS = 2;
export const DEFAULT_CLEANUP_EVERY_MS = 5000;
export const MAX_NAME_CHARACTERS = 120;
export const MAX_BRIEF_CHARACTERS = 20_000;
