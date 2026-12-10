import { withWriteTransaction } from '@heynixie/log/records';
import { requireLease } from '../lease/require-lease';
import type { StartedClaim, TasksContext } from '../types';
import { writeHeldInTransaction } from './write-held-in-transaction';

// A step that the gate held ends with no commit.
export async function writeStepHeld(context: TasksContext, claim: StartedClaim): Promise<void> {
  await withWriteTransaction(context.log.writer, async (tx) => {
    await requireLease(tx, claim.lease, context.clock.now());
    await writeHeldInTransaction(tx, context, claim);
  });
}
