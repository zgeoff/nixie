import { pickWaitOperations } from './pick-wait-operations.ts';

// Why a task that was given these actions can't wait for the trigger, or null. The list of a task holds
// what it may wait for beside its tools.
export function pickWaitIssue(
  actions: readonly string[] | null,
  on: string,
  triggers: readonly string[],
): string | null {
  const heard = pickWaitOperations(actions, triggers).operations;

  return triggers.includes(on) && heard?.includes(on) === false
    ? `add ${on} to actions, because the task waits for it`
    : null;
}
