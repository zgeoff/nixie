export const TASK_SUBJECT_TYPE = 'tasks.task';

// One run of a task. Every call of the run names it in its cause, and a stop revokes it alone, so the
// next run of an ongoing task acts with a fresh capability.
export const RUN_SUBJECT_TYPE = 'tasks.run';

// A message of any thread, which the threads service keeps.
export const MESSAGE_SUBJECT_TYPE = 'threads.message';

// The ID a message names the main thread by, beside the IDs of tasks.
export const CONVERSATION_ID = 'conversation';
export const MAX_MESSAGE_CHARACTERS = 8000;
export const DEFAULT_SLOTS = 2;
export const MAX_NAME_CHARACTERS = 120;
export const MAX_BRIEF_CHARACTERS = 20_000;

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
