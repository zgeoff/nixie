import { subscribeToCommits } from '@heynixie/log/records';
import { waitUntil } from '@zgeoff/std';
import type { TasksContext } from '../types';
import type { RunningStep, StepIdentity } from './read-running-step';

export interface StepEndWait {
  readonly context: Pick<TasksContext, 'log' | 'clock'>;

  // reads the step that runs now, null when none does or its lease has expired
  readonly readStep: () => Promise<RunningStep | null>;

  readonly step: StepIdentity;

  // rejects the wait when it aborts
  readonly stopping: AbortSignal;
}

// Resolves once the step no longer runs: it committed, failed or released its lease, a rerun
// claimed it again, or its lease expired. It reads the running step again after each commit, and
// when the lease's expiry passes on the clock. Rejects when the signal aborts.
export async function waitForStepEnd(wait: StepEndWait): Promise<void> {
  const step = wait.step;

  await waitUntil({
    read: wait.readStep,
    isDone: (current) => !isSameStep(current, step),
    onChange: (wake) => subscribeToCommits(wait.context.log.writer, wake),
    wakeAtMs: (current) => current?.expiresAtMs ?? null,
    clock: wait.context.clock,
    signal: wait.stopping,
  });
}

function isSameStep(current: RunningStep | null, step: StepIdentity): boolean {
  return current?.stepKey === step.stepKey && current.generation === step.generation;
}
