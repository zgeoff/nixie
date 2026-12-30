export const TASK_SUBJECT_TYPE = 'tasks.task';

// One run of a task. Every call of the run names it in its cause, and a stop revokes it alone, so the
// next run of an ongoing task acts with a fresh capability.
export const RUN_SUBJECT_TYPE = 'tasks.run';

// How many times in a row threads wake each other until the user sets another number, and the most
// they can set.
export const DEFAULT_WAKE_LIMIT = 20;
export const MAX_WAKE_LIMIT = 1000;
