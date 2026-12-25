export const TASK_SUBJECT_TYPE = 'tasks.task';

// What the pages read about tasks, which any change of one makes old.
export const TASK_READS = ['tasks.list', 'tasks.read', 'tasks.runs', 'tasks.notices'] as const;

// What the page of a task reads of its thread.
export const THREAD_READS = ['threads.read', 'agent.turns', 'tasks.read-unwoken'] as const;

// What the change form shows for a list with no names in it.
export const NOTHING_WORD = 'nothing';
