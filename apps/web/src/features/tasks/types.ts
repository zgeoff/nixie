import type { OutputOf } from '@heynixie/contract';

type TaskList = OutputOf<'tasks.list'>;

export type Task = TaskList['tasks'][number];

export type OpenState = 'running' | 'waiting' | 'paused';

// The address of the page. No state lists every open task.
export interface TasksSearch {
  readonly state?: OpenState;
}

// Work beside the tasks that another feature gives, such as coding sessions.
export type OtherWork = TaskList['otherWork'][number];

// One task with everything it was given.
export type WholeTask = OutputOf<'tasks.read'>;

export type TaskRun = OutputOf<'tasks.runs'>['runs'][number];

// A time that came late, or that went by and started nothing.
export type PassedTime = WholeTask['passed'][number];

export type TaskNotice = OutputOf<'tasks.notices'>['notices'][number];

export type ThreadEntry = OutputOf<'threads.read'>['entries'][number];

export type TaskTurn = OutputOf<'agent.turns'>[number];

export type OfferedRules = NonNullable<OutputOf<'tasks.change'>['rules']>;

// A message that the assistant sent to a task from the conversation.
export interface SentMessage {
  readonly actionID: string;

  // when the assistant called the tool
  readonly atMs: number;
  readonly taskID: string;

  // the task's name as the message went
  readonly taskName: string;

  // when the message came to the task's thread, or null for one that waits for the next start
  readonly placeAtMs: number | null;
}
