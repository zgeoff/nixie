import type { SubjectRef } from '@heynixie/kernel';

// A task as its rules read it. The distribution reads it from the feature that owns tasks.
export interface RuledTask {
  readonly name: string;
  readonly task: SubjectRef;

  // the subject type of one of its runs, and the actor its runs act as
  readonly runType: string;
  readonly actorID: string;

  // false for a task with one run and no more, whose rules would stand for nothing
  readonly runsAgain: boolean;

  // each operation the task was given by name; none for a task that was given everything
  readonly operations: readonly string[];
}

// The rules that would let one task run without asking, in words.
export interface TaskProposal {
  readonly changes: readonly string[];
  readonly mayStillAsk: readonly string[];
  readonly refused: readonly string[];
}
