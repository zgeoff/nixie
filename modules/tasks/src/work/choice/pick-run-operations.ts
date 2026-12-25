import { END_TASK_OPERATION, KEPT_AREAS } from '../constants.ts';
import { isCovered } from './is-covered.ts';
import { isNamedOnly } from './is-named-only.ts';

export interface RunChoice {
  // null for all that a task may hold.
  readonly actions: readonly string[] | null;
  readonly isOngoing: boolean;

  // What it keeps beside its choice: what comes with the tools it was given, what its context sources
  // run, and what the column calls the servers' tools it was given some of.
  readonly kept?: readonly string[];
}

// The exact operations and triggers one run gets, out of those its thread may have. Time's and tasks'
// own stay whatever the task was given, and only an ongoing task ends itself.
export function pickRunOperations(choice: RunChoice, allowed: readonly string[]): string[] {
  const actions = choice.actions;

  if (actions === null) {
    return allowed.filter(
      (name) => (choice.isOngoing || name !== END_TASK_OPERATION) && !isNamedOnly(name),
    );
  }

  const kept = [...actions, ...KEPT_AREAS, ...(choice.kept ?? [])];

  return allowed.filter(
    (name) => (choice.isOngoing || name !== END_TASK_OPERATION) && isCovered(kept, name),
  );
}
