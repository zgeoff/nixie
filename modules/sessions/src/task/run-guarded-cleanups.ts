import type { StepEndWait } from '@heynixie/tasks/task';
import { readRunningStep, waitForStepEnd } from '@heynixie/tasks/task';
import type { SessionGuard } from '../utils/make-session-guard';

export interface GuardedCleanups {
  readonly context: StepEndWait['context'];
  readonly taskIDs: readonly string[];

  // every guard but a cleaned task's, and each guard made later, holds at once, and a cleaned
  // task's guard holds once its cleanup begins, so no task turn starts before the stop that follows
  readonly isHolding: boolean;
  readonly guards: ReadonlyMap<string, SessionGuard>;
  readonly holdLaterGuards: () => void;

  // the task's guard; a cleanup passes false for whether a guard made now starts held, because it
  // holds the guard itself once its own cleanup begins
  readonly resolveGuard: (taskID: string, isHeldAtStart: boolean) => SessionGuard;

  // runs once the task's last step has ended
  readonly clean: (taskID: string) => Promise<void>;
}

// Cleans each task's session in turn, behind the task's guard.
export async function runGuardedCleanups(cleanups: GuardedCleanups): Promise<void> {
  if (cleanups.isHolding) {
    cleanups.holdLaterGuards();

    for (const [taskID, guard] of cleanups.guards) {
      if (!cleanups.taskIDs.includes(taskID)) {
        guard.hold();
      }
    }
  }

  for (const taskID of cleanups.taskIDs) {
    const guard = cleanups.resolveGuard(taskID, false);

    const cleanup = guard.withInvalidation(async (lastStep, stopping) => {
      if (lastStep !== undefined) {
        await waitForStepEnd({
          context: cleanups.context,
          readStep: () => readRunningStep(cleanups.context, taskID),
          step: lastStep,
          stopping,
        });
      }

      await cleanups.clean(taskID);
    });

    if (cleanups.isHolding) {
      guard.hold();
    }

    await cleanup;
  }
}
