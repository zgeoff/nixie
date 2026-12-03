import { WringerError } from '@wringer/core';
import invariant from 'tiny-invariant';
import { monotonicClock } from './constants';
import { pickProposalWaitStep } from './pick-proposal-wait-step';
import { pickTaskRefusal } from './pick-task-refusal';
import type { WaitClock } from './types';

type ListedTask = Parameters<typeof pickTaskRefusal>[0][number];

interface TaskWait {
  readonly name: string;
  readonly state: string;
  readonly record: string;
  readonly waitMs?: number | undefined;
}

// With no `waitMs` it reads once. With one, it refuses a match read after the wait ran out.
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
      throw new WringerError('check-failed', { message: step.message, data: listed });
    }

    await clock.sleep(step.sleepMs);
  }
}
