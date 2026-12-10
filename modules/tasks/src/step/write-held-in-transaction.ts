import { writeRecordsInTransaction } from '@heynixie/log/records';
import type { Transaction } from 'kysely';
import { buildPausedRecord } from '../task/record/build-paused-record';
import type { TaskClaim, TasksContext, TasksTables } from '../types';
import { resetLease } from '../utils/reset-lease';
import { taskLeaseExpiredCodec } from '../utils/task-lease-expired-codec';
import { taskStepInterruptedCodec } from '../utils/task-step-interrupted-codec';

// Run it after the lease check of the caller's write transaction. The task goes back to ready with
// the work it had and the lease frees, and a control that changed the task meanwhile, such as a
// stop, keeps its state.
export async function writeHeldInTransaction(
  tx: Transaction<unknown>,
  context: Pick<TasksContext, 'definitions' | 'log'>,
  claim: TaskClaim,
): Promise<void> {
  const taskID = claim.lease.workID;
  const definitions = context.definitions();

  const task = await tx
    .$extendTables<TasksTables>()
    .selectFrom('tasks')
    .select(['state', 'started_step_key', 'pause_requested'])
    .where('task_id', '=', taskID)
    .executeTakeFirstOrThrow();

  const isRunning = task.state === 'running' && task.started_step_key === claim.stepKey;

  if (isRunning) {
    await writeRecordsInTransaction(tx, context.log, [
      {
        kind: 'task.step_interrupted',
        definitions,
        thread: taskID,
        payload: taskStepInterruptedCodec.encode({
          taskID,
          stepKey: claim.stepKey,
          isHeld: true,
        }),
      },
      {
        kind: 'task.lease_expired',
        definitions,
        thread: taskID,
        payload: taskLeaseExpiredCodec.encode({ taskID }),
      },
      ...(task.pause_requested === 1 ? [buildPausedRecord(taskID, 'ready', definitions)] : []),
    ]);
  }

  await resetLease(tx, claim.lease);
}
