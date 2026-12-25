import type { CreateTasksOptions } from '../types.ts';
import { pickWaitOperations } from './pick-wait-operations.ts';

interface WaitFacts {
  readonly triggers: readonly string[];
  readonly time: Pick<CreateTasksOptions['time'], 'area'>;
}

// Why a task that was given these actions can't wait for the trigger, or null. The list of a task holds
// what it may wait for beside its tools.
export function pickWaitIssue(
  actions: readonly string[] | null,
  on: string,
  facts: WaitFacts,
): string | null {
  const heard = pickWaitOperations(actions, facts.triggers, facts.time).operations;

  return facts.triggers.includes(on) && heard?.includes(on) === false
    ? `add ${on} to actions, because the task waits for it`
    : null;
}
