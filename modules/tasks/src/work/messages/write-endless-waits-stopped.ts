import type { WriteTx } from '@heynixie/kernel';
import type { TasksScope } from '../../types.ts';
import type { TaskItem, TaskParts } from '../types.ts';

interface Woken {
  readonly threadID: string;

  // The message from the user that woke the thread.
  readonly messageID: string;
}

// Stops what a one-off waits for with no end once a message from the user wakes it, so the turn that
// answers can end the task, and tells it in that turn. An ongoing task ends no run for a wait.
export async function writeEndlessWaitsStopped(
  tx: WriteTx<TasksScope>,
  parts: Pick<TaskParts, 'messages' | 'work'>,
  task: Pick<TaskItem, 'is_ongoing'>,
  woken: Woken,
): Promise<void> {
  if (task.is_ongoing === 1) {
    return;
  }

  const count = await parts.work.stopEndlessWaits(tx.wired, woken.threadID);

  if (count === 0) {
    return;
  }

  await parts.messages.deliver(tx.wired, woken.threadID, 'waitsStopped', {
    key: `waits-stopped/${woken.messageID}`,
    value: { count },
    copies: [],
    wake: false,
  });
}
