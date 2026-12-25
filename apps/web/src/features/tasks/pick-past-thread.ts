import type { WholeTask } from './types.ts';

// The thread that a link asks for when it is one of the task's earlier ones. null for the newest, which
// the page shows anyway, and for a thread that isn't the task's.
export function pickPastThread(
  task: Pick<WholeTask, 'taskID' | 'threadID'>,
  asked: string | null,
): string | null {
  if (asked === null || asked === task.threadID) {
    return null;
  }

  const own = `tasks/${task.taskID}`;

  return asked === own || asked.startsWith(`${own}/`) ? asked : null;
}
