import type { SubjectRef } from '@heynixie/kernel';
import type { TaskRuleChanges } from '../propose/collect-task-rule-changes.ts';

// A task as its rules read it. The distribution reads it from the feature that owns tasks.
export interface RuledTask {
  readonly name: string;
  readonly task: SubjectRef;

  // the subject type of one of its runs, and the actor its runs act as
  readonly runType: string;
  readonly actorID: string;

  // Whether the task goes on, or was made to start later, once or more. False for a one-off that started
  // at once, whose first question comes while you are there.
  readonly startsLater: boolean;

  // each operation the task was given by name; none for a task that was given everything
  readonly operations: readonly string[];

  // the places outside nixie that its tools may reach, as parseTaskPlaces gives them
  readonly places: readonly string[];
}

export interface GrantChanges extends TaskRuleChanges {
  // the places a deny refuses the task, in words: one that it lists, or every place of a kind
  readonly refusedPlaces: readonly string[];
}

// The rules that would let one task run without asking, in words.
export interface TaskProposal {
  readonly changes: readonly string[];
  readonly mayStillAsk: readonly string[];
  readonly refused: readonly string[];

  // the task's places that a deny refuses, and each kind of which it refuses every place, such as
  // every site
  readonly refusedPlaces: readonly string[];

  // What asks wherever the rules stand: a call that reaches a place the task wasn't given. It tells the
  // assistant how to add one.
  readonly elsewhere: string;
}
