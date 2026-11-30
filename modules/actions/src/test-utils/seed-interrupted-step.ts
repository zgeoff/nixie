import type { StartedClaim } from '@heynixie/tasks/task';
import { claimTask } from '@heynixie/tasks/task';
import type { TestTasks } from '@heynixie/tasks/test-utils';
import invariant from 'tiny-invariant';

// The step's lease runs out, and a runner claims the task again, as a rerun does after a restart.
// The claim writes the interruption of the earlier attempt and starts the same step again.
export async function seedInterruptedStep(
  tasks: Pick<TestTasks, 'context' | 'clock'>,
  step: StartedClaim,
): Promise<StartedClaim> {
  tasks.clock.advance(60_001);

  const rerun = await claimTask(tasks.context, { holder: 'step-runner', leaseMs: 60_000 });

  invariant(rerun?.stepKey === step.stepKey, 'the rerun starts the step that was interrupted');

  return rerun;
}
