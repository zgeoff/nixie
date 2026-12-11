import { withWriteTransaction, writeRecordsInTransaction } from '@heynixie/log/records';
import { requireLease } from '../lease/require-lease';
import { withRunEndSettled } from '../run/with-run-end-settled';
import { writeRunEndInTransaction } from '../run/write-run-end-in-transaction';
import { runEndedHook } from '../runner/run-ended-hook';
import type {
  StartedClaim,
  StepEndingHold,
  StepErrored,
  TasksContext,
  TasksTables,
} from '../types';
import { resetLease } from '../utils/reset-lease';
import type { StepErrorOptions } from './build-step-failure-plan';
import { buildStepFailurePlan } from './build-step-failure-plan';
import { probeWakingInputSince } from './probe-waking-input-since';
import { writeHeldInTransaction } from './write-held-in-transaction';

export interface StepErrorFailure extends StepErrorOptions {
  readonly error: unknown;

  // when it gives true, the step ends held and no step error is written
  readonly hold?: StepEndingHold;
}

// Gives null when the step's hold ended it held.
export async function writeStepError(
  context: TasksContext,
  claim: StartedClaim,
  failure: StepErrorFailure,
  signal?: AbortSignal,
): Promise<StepErrored | null> {
  const errored = await withRunEndSettled(
    context,
    () => writeStepErrorTransaction(context, claim, failure),
    { lease: claim.lease, ...(signal === undefined ? {} : { signal }) },
  );

  if (errored?.nextState === 'failed') {
    await runEndedHook(context, errored.taskID, 'failed');
  }

  return errored;
}

function writeStepErrorTransaction(
  context: TasksContext,
  claim: StartedClaim,
  failure: StepErrorFailure,
): Promise<StepErrored | null> {
  const taskID = claim.lease.workID;

  return withWriteTransaction(context.log.writer, async (tx) => {
    const now = context.clock.now();

    await requireLease(tx, claim.lease, now);

    if ((await failure.hold?.(tx)) === true) {
      await writeHeldInTransaction(tx, context, claim);

      return null;
    }

    const task = await tx
      .$extendTables<TasksTables>()
      .selectFrom('tasks')
      .select(['step_errors', 'is_conversation', 'pause_requested'])
      .where('task_id', '=', taskID)
      .executeTakeFirstOrThrow();

    const hasWakeSinceStart = await probeWakingInputSince(tx, taskID, claim.startSequence);

    const plan = buildStepFailurePlan(
      {
        taskID,
        stepKey: claim.stepKey,
        stepErrors: task.step_errors,
        isConversation: task.is_conversation === 1,
        isPauseRequested: task.pause_requested === 1,
        hasWakeSinceStart,
        now,
        definitions: context.definitions(),
      },
      failure.error,
      failure,
    );

    await writeRecordsInTransaction(tx, context.log, plan.records);

    if (plan.nextState === 'failed') {
      await writeRunEndInTransaction(tx, context, {
        taskID,
        trigger: { kind: 'failed' },
        endedBy: `step:${claim.stepKey}`,
        stepKey: claim.stepKey,
        errors: plan.errors,
      });
    }

    await resetLease(tx, claim.lease);

    return {
      taskID,
      stepKey: claim.stepKey,
      errors: plan.errors,
      errorLimit: failure.maxStepErrors,
      nextState: plan.nextState,
      retryAt: plan.retryAt,
      error: failure.error,
    };
  });
}
