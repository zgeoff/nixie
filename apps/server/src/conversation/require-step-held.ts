import { readLeasedStepHop } from '@heynixie/tasks/runner';
import { parseStepRunID } from '@heynixie/tasks/task';
import type { ToolRun } from '@heynixie/tools/definition';
import type { Transaction } from 'kysely';

// Run this inside the write transaction, which holds against every claim until it commits. A run
// with no step, such as the conversation's, holds nothing to lose.
export async function requireStepHeld(
  tx: Transaction<unknown>,
  run: Pick<ToolRun, 'thread' | 'stepRunID'>,
  nowMs: number,
): Promise<void> {
  if (run.stepRunID === undefined) {
    return;
  }

  const step = parseStepRunID(run.stepRunID);
  const hop = step === null ? null : await readLeasedStepHop(tx, run.thread, step, nowMs);

  if (hop === null) {
    throw new Error('the step that made this call has ended, so it proposed nothing');
  }
}
