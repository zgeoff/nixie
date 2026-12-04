import { subscribeToCommits } from '@heynixie/log/records';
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
  const stopping = wait.stopping;
  const round = { wake: new AbortController(), hasCommit: false };

  const onCommit = (): void => {
    round.hasCommit = true;

    round.wake.abort();
  };

  const onStop = (): void => {
    round.wake.abort();
  };

  const unsubscribe = subscribeToCommits(wait.context.log.writer, onCommit);

  stopping.addEventListener('abort', onStop, { once: true });

  try {
    while (true) {
      stopping.throwIfAborted();

      round.wake = new AbortController();

      round.hasCommit = false;

      const current = await wait.readStep();

      stopping.throwIfAborted();

      if (!isSameStep(current, step)) {
        return;
      }

      if (current.expiresAtMs <= wait.context.clock.now()) {
        continue;
      }

      if (!round.hasCommit) {
        const clock = wait.context.clock;

        await clock.sleep(current.expiresAtMs - clock.now(), round.wake.signal);
      }
    }
  } finally {
    unsubscribe();

    stopping.removeEventListener('abort', onStop);
  }
}

function isSameStep(current: RunningStep | null, step: StepIdentity): current is RunningStep {
  return current?.stepKey === step.stepKey && current.generation === step.generation;
}
