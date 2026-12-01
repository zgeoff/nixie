import { WringerError } from '@wringer/core';
import invariant from 'tiny-invariant';
import { pickProposalWaitStep } from './pick-proposal-wait-step';
import { pickTaskRefusal } from './pick-task-refusal';

type ListedTask = Parameters<typeof pickTaskRefusal>[0][number];

interface TaskWait {
  readonly name: string;
  readonly state: string;
  readonly record: string;
  readonly waitMs?: number | undefined;
}

interface WaitClock {
  readonly nowMs: () => number;
  readonly sleep: (durationMs: number) => Promise<void>;
}

const monotonicClock: WaitClock = {
  nowMs: () => performance.now(),
  sleep: (durationMs) => Bun.sleep(durationMs),
};

// Lists the tasks until the named one matches, and fails with `check-failed` when it does not in
// time. With no `waitMs` it reads once. It returns the list and the matched task.
export async function waitForTask(
  listTasks: () => Promise<{ readonly tasks: readonly ListedTask[] }>,
  wait: TaskWait,
  clock: WaitClock = monotonicClock,
): Promise<{ tasks: ListedTask[]; task: ListedTask }> {
  const startedAtMs = clock.nowMs();

  for (;;) {
    const listed = await listTasks();

    const refusal = pickTaskRefusal(listed.tasks, wait);

    const step = pickProposalWaitStep({
      refusal,
      waitMs: wait.waitMs,
      startedAtMs,
      nowMs: clock.nowMs(),
    });

    if (step.kind === 'accept') {
      const task = listed.tasks.find((listedTask) => listedTask.name === wait.name);

      invariant(task !== undefined, 'an accepted task is in the list');

      return { tasks: [...listed.tasks], task };
    }

    if (step.kind === 'fail') {
      throw new WringerError('check-failed', { message: refusal ?? '', data: listed });
    }

    await clock.sleep(step.sleepMs);
  }
}
