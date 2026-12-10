import { createShortID } from '@heynixie/db/database';
import { withWriteTransaction, writeRecordsInTransaction } from '@heynixie/log/records';
import { requireLease, waitAtFaultPoint } from '@heynixie/tasks/runner';
import type { TasksContext } from '@heynixie/tasks/task';
import type { ActionStatus, AllowedCall } from '../types';
import { buildActionHash } from './build-action-hash';
import { readRepeat } from './read-repeat';

export interface QueuedAction {
  readonly actionID: string;
  readonly status: ActionStatus;

  readonly isRepeat: boolean;
}

// An allowed call queues an action.
export async function createAllowedAction(
  context: TasksContext,
  call: AllowedCall,
): Promise<QueuedAction> {
  if (call.decision.outcome !== 'allow') {
    throw new Error(`a call the decision point answered ${call.decision.outcome} queues nothing`);
  }

  const taskID = call.step.lease.workID;

  if (NIXIE_TEST_BUILD) {
    await waitAtFaultPoint('queue.commit.before', { kind: 'task', id: taskID });
  }

  const queued = await withWriteTransaction(context.log.writer, async (tx) => {
    await requireLease(tx, call.step.lease, context.clock.now());

    await call.requireUncut?.(tx);

    // an action queued before the hash covered the destinations holds the older hash
    const earlier = await readRepeat(tx, {
      taskID,
      actionHashes: [call.actionHash, buildActionHash(call.tool, call.arguments)],
      stepKeys: [call.step.stepKey, ...(call.turnStepKeys ?? [])],
    });

    if (earlier !== null) {
      return { actionID: earlier.actionID, status: earlier.status, isRepeat: true };
    }

    const actionID = crypto.randomUUID();

    await writeRecordsInTransaction(tx, context.log, [
      {
        kind: 'action.queued',
        definitions: context.definitions(),
        thread: taskID,
        decision: call.decision,
        payload: {
          actionID,
          shortID: createShortID(),
          taskID,
          stepKey: call.step.stepKey,
          tool: call.tool,
          actionHash: call.actionHash,
          nextAttemptAt: context.clock.now(),
          ...(call.callSequence === undefined ? {} : { callSequence: call.callSequence }),
          ...(call.effects === undefined ? {} : { effects: [...call.effects] }),
          ...(call.deadlineAt === undefined || call.deadlineAt === null
            ? {}
            : { deadlineAt: call.deadlineAt }),
        },
        erasable: { arguments: call.arguments },
      },
    ]);

    return { actionID, status: 'pending' as const, isRepeat: false };
  });

  if (NIXIE_TEST_BUILD && !queued.isRepeat) {
    await waitAtFaultPoint('queue.commit.after', { kind: 'action', id: queued.actionID });
  }

  return queued;
}
