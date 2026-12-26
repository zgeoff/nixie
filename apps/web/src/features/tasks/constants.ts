export const TASK_SUBJECT_TYPE = 'tasks.task';

// How the assistant messages a task from the conversation.
export const MESSAGE_OPERATION = 'tasks.message';

// What the pages read about tasks, which any change of one makes old.
export const TASK_READS = ['tasks.list', 'tasks.read', 'tasks.runs', 'tasks.notices'] as const;

// What the page of a task reads of its thread.
export const THREAD_READS = ['threads.read', 'agent.turns'] as const;

// What the change form shows for a list of tools with no names in it.
export const NOTHING_WORD = 'nothing';
