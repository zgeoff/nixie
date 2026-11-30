import { readLeasedStepHop } from '@heynixie/tasks/runner';
import { parseStepRunID } from '@heynixie/tasks/task';
import type { Transaction } from 'kysely';
import type { WriteCaller } from '../gate/gate-context';
import { StepEndedError } from '../utils/error/step-ended-error';

// A stop withdraws a task's proposals once, so a call that runs on after it must write none. Run
// this inside the write transaction, which holds against every claim until it commits.
export async function requireStepHeld(
  tx: Transaction<unknown>,
  caller: Pick<WriteCaller, 'stepRunID' | 'taskID'>,
  now: number,
): Promise<void> {
  if (caller.stepRunID === undefined) {
    return;
  }

  const step = parseStepRunID(caller.stepRunID);
  const hop = step === null ? null : await readLeasedStepHop(tx, caller.taskID, step, now);

  if (hop === null) {
    throw new StepEndedError();
  }
}
