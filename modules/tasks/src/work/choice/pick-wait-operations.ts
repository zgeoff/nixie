import { pickRunOperations } from './pick-run-operations.ts';

const TIME_TRIGGERS = ['time.at', 'time.repeats'];

// What a task's wait may hear, out of the trigger it names and those of time, which every task keeps.
// Left out for a task that was given everything.
export function pickWaitOperations(
  actions: readonly string[] | null,
  on: string,
): { readonly operations?: readonly string[] } {
  return actions === null
    ? {}
    : {
        operations: pickRunOperations({ actions, isOngoing: true }, [
          ...new Set([on, ...TIME_TRIGGERS]),
        ]),
      };
}
