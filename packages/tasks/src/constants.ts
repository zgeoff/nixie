export const TASK_EVENT_KINDS = [
  'tasks.started',
  'tasks.replied',
  'tasks.ended',
  'tasks.cleaned',
  'tasks.cleanup-due',
] as const;

export const TASK_SUBJECT_TYPE = 'task';

// The sender name a report reaches the main thread under.
export const TASK_SENDER = 'tasks';
export const DEFAULT_SLOTS = 2;
export const DEFAULT_CLEANUP_EVERY_MS = 5000;
export const MAX_NAME_CHARACTERS = 120;
export const MAX_BRIEF_CHARACTERS = 20_000;
