import type { CreateTasksOptions } from '../types.ts';
import { pickRunOperations } from './pick-run-operations.ts';

// What a task's wait may hear, out of the triggers a task may wait for: those it was given, and those of
// time, which every task keeps. Left out for a task that was given everything.
export function pickWaitOperations(
  actions: readonly string[] | null,
  triggers: readonly string[],
  time: Pick<CreateTasksOptions['time'], 'area'>,
): { readonly operations?: readonly string[] } {
  return actions === null
    ? {}
    : { operations: pickRunOperations({ actions, isOngoing: true, kept: [time.area] }, triggers) };
}
