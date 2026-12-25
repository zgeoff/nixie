import type { SubjectRef, WiredReadPort } from '@heynixie/kernel';

// What rules for one subject would cover, such as a task. The distribution reads it from the feature
// that owns the subject.
export interface Grant {
  // the subject in full words, as they stand inside a sentence, such as: the task "Sort mail"
  readonly name: string;

  // the subject type of one of its runs, and the actor its runs act as
  readonly runType: string;
  readonly actorID: string;

  // false for a subject with one run and no more, whose rules would stand for nothing
  readonly runsAgain: boolean;

  // each operation the subject was given by name; none for one that was given everything
  readonly operations: readonly string[];
}

export interface GrantWiring {
  // The grant of any subject, or null for one that has none, such as one that is missing or has ended.
  readonly read: WiredReadPort<[subject: SubjectRef], Grant | null>;
}

// The rules that would let one subject's runs go without asking, in words.
export interface GrantProposal {
  readonly changes: readonly string[];
  readonly mayStillAsk: readonly string[];
  readonly refused: readonly string[];
}
