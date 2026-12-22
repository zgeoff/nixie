import { END_TASK_OPERATION, KEPT_AREAS } from '../constants.ts';
import { isCovered } from './is-covered.ts';

export interface RunChoice {
  // null for all that a task may hold.
  readonly actions: readonly string[] | null;
  readonly isOngoing: boolean;
}

// The exact operations and triggers one run gets, out of those its thread may have. Time's and tasks'
// own stay whatever the task was given, and only an ongoing task ends itself.
export function pickRunOperations(choice: RunChoice, allowed: readonly string[]): string[] {
  const actions = choice.actions;

  return allowed.filter(
    (name) =>
      (choice.isOngoing || name !== END_TASK_OPERATION) &&
      (actions === null || isCovered([...actions, ...KEPT_AREAS], name)),
  );
}
