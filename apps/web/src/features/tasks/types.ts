import type { OutputOf } from '@heynixie/contract';

export type Task = OutputOf<'tasks.list'>['tasks'][number];

// One task with everything it was given.
export type WholeTask = OutputOf<'tasks.read'>;

export type TaskRuns = OutputOf<'tasks.runs'>;

// A time that came late, or that went by and started nothing.
export type PassedTime = WholeTask['passed'][number];

export type TaskNotice = OutputOf<'tasks.notices'>['notices'][number];

export type ThreadEntry = OutputOf<'threads.read'>['entries'][number];

export type TaskTurn = OutputOf<'agent.turns'>[number];

export type OfferedRules = NonNullable<OutputOf<'tasks.change'>['rules']>;

// What a change of a task asks you to allow.
export interface ChangeOffer {
  readonly rules: OfferedRules;

  // Whether the change itself waits for your yes, and not only what the task may do unasked.
  readonly isWaiting: boolean;
}
