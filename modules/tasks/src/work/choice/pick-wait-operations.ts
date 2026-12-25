import type { CreateTasksOptions } from '../types.ts';
import { pickRunOperations } from './pick-run-operations.ts';

// What a task's wait may hear, out of the trigger it names and those of time, which every task keeps.
// Left out for a task that was given everything.
export function pickWaitOperations(
  actions: readonly string[] | null,
  on: string,
  time: CreateTasksOptions['time'],
): { readonly operations?: readonly string[] } {
  return actions === null
    ? {}
    : {
        operations: pickRunOperations({ actions, isOngoing: true, kept: [time.area] }, [
          ...new Set([on, ...time.triggers]),
        ]),
      };
}
