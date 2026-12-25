import type { OutputOf } from '@heynixie/contract';
import type { Task } from './types.ts';

type RestoredThread = NonNullable<OutputOf<'threads.read-restored'>>['threads'][number];

export interface RestoredTask {
  readonly taskID: string;
  readonly name: string;
  readonly hasOpenStep: boolean;
  readonly openActions: number;
}

// The tasks among the threads that a restore cut, one line for each task.
export function collectRestoredTasks(
  threads: readonly RestoredThread[],
  tasks: readonly Pick<Task, 'taskID' | 'name'>[],
): readonly RestoredTask[] {
  const cut = new Map<string, RestoredTask>();

  for (const thread of threads) {
    const [area, taskID] = thread.threadID.split('/');

    if (area === 'tasks' && taskID !== undefined) {
      const before = cut.get(taskID);

      cut.set(taskID, {
        taskID,
        name: tasks.find((task) => task.taskID === taskID)?.name ?? 'A task',
        hasOpenStep: thread.hasOpenStep || before?.hasOpenStep === true,
        openActions: thread.openActions + (before?.openActions ?? 0),
      });
    }
  }

  return [...cut.values()];
}
