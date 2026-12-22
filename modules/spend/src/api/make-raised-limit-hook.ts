import type { TaskRaiseHook } from '@heynixie/api';
import { toErrorFields } from '@heynixie/logger';
import { pickSandboxLimit } from '@heynixie/models';
import type { RaisedSandboxLimit } from '@heynixie/tasks/task';
import { readRaisedSandboxLimit } from '@heynixie/tasks/task';
import { ignoreRejection } from '@zgeoff/std';
import { patchLimitUntilSet } from '../limit/patch-limit-until-set';
import type { SpendContext } from '../types';

// The sandbox's limit follows a raise off the call that raised, and goes again until the gateway
// takes it, because a raise the gateway cannot hear still resumes the task, and the next task run's
// start sets the limit too.
export function makeRaisedLimitHook(spend: SpendContext): TaskRaiseHook {
  return (context, taskID, raised) => {
    ignoreRejection(
      runRaisedLimitPatch(context, spend, raised, taskID),
      "a failed patch is logged, and the next run's start sets the limit too",
    );
  };
}

const raisedLimitRetryMs = 5000;

async function runRaisedLimitPatch(
  context: Parameters<TaskRaiseHook>[0],
  spend: SpendContext,
  raised: RaisedSandboxLimit,
  taskID: string,
): Promise<void> {
  const logger = context.logger ?? (() => {});

  // A step that began after the raise reads a newer count, and sets the limit itself from the same
  // log, so this patch goes only while no newer read exists.
  const readLimit = async () => {
    const current = await readRaisedSandboxLimit(context, taskID);

    if (
      current === null ||
      current.sandbox !== raised.sandbox ||
      current.readCount !== raised.readCount
    ) {
      return null;
    }

    return {
      limit: pickSandboxLimit({
        startMicros: current.countMicros,
        leftDollars: current.leftDollars,
      }),
    };
  };

  try {
    await patchLimitUntilSet(
      spend,
      { sandbox: raised.sandbox, readLimit },
      { retryMs: raisedLimitRetryMs, logger },
    );
  } catch (error) {
    logger('spend.sandbox_limit_patch_failed', toErrorFields(error), 'error');
  }
}
