import type { Sandbox } from '@heynixie/sandbox';
import type { Actor } from 'xstate';
import type { TaskImp, taskImpMachine } from '../sandbox/task-imp-machine';
import type { AbandonedSandboxes } from '../utils/create-abandoned-sandboxes';
import { runGuestPurge } from '../utils/run-guest-purge';
import type { StartedRun } from './read-started-run';
import { releaseTaskImp } from './release-task-imp';

export interface TaskSandboxes {
  readonly run: Pick<StartedRun, 'harness' | 'command'>;

  // the task's listed sandboxes
  readonly sandboxes: readonly Sandbox[];
  readonly abandoned: Pick<AbandonedSandboxes, 'remove'>;
  readonly resolveImp: () => Actor<typeof taskImpMachine>;
}

// A loop guest keeps no session state, but one that outside text took over can leave files in its
// sandbox, so each of the task's sandboxes retires with no acquire and no wait for its removal.
// Any other guest purges its session state in the task's imp.
export async function cleanTaskSandboxes(task: TaskSandboxes): Promise<void> {
  if (task.run.harness.roles !== null) {
    for (const sandbox of task.sandboxes) {
      task.abandoned.remove(sandbox);
    }

    return;
  }

  const imp = task.resolveImp();
  const acquired = Promise.withResolvers<TaskImp>();

  imp.send({ type: 'acquire', reply: acquired });

  const held = await acquired.promise;

  try {
    await runGuestPurge({
      harness: task.run.harness,
      sandbox: held.sandbox,
      command: task.run.command,
    });
  } finally {
    await releaseTaskImp(imp);
  }
}
