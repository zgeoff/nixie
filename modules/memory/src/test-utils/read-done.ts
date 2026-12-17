import type { ActionResult } from '@heynixie/kernel';
import invariant from 'tiny-invariant';

// The value of an action a test needs to have run, such as the write it then changes.
export function readDone<Output>(result: ActionResult<Output>): Output {
  invariant(result.kind === 'done', `the action ended ${result.kind}`);

  return result.value;
}

// The same, for an action the test is still waiting on.
export async function readDoneValue<Output>(
  pending: Promise<ActionResult<Output>>,
): Promise<Output> {
  const result = await pending;

  return readDone(result);
}

// The action ID of an action the policy held for the owner to answer.
export function readAskedID(result: ActionResult): string {
  invariant(result.kind === 'asked', `the action ended ${result.kind}`);

  return result.actionID;
}
