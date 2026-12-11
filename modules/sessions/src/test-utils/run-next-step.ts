import type { RunStep, StepErrored, TasksContext } from '@heynixie/tasks/task';
import { claimTask, runTaskStep } from '@heynixie/tasks/task';

// Gives the step's error, as the runner hands it to the step error log, or null when the step
// ended with no error.
export async function runNextStep(
  context: TasksContext,
  runStep: RunStep,
): Promise<StepErrored | null> {
  const claim = await claimTask(context, { holder: 'runner-a', leaseMs: 60_000 });

  if (claim === null) {
    throw new Error('no task had work to claim');
  }

  return runTaskStep(context, claim, {
    runStep,
    leaseMs: 60_000,
    logger: () => {},
    maxStepErrors: 3,
    retryDelayMs: 30_000,
    maxRetryDelayMs: 300_000,
  });
}
