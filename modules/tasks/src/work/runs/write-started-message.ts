import type { WriteTx } from '@heynixie/kernel';
import type { TasksScope } from '../../types.ts';
import type { TaskItem, TaskParts } from '../types.ts';

export interface TellStart {
  readonly threadID: string;
  readonly runID: string;

  // When the start before it opened, or null for the first.
  readonly earlierAtMs: number | null;
}

// Tells a start when the one before it was, so a brief that says "since last time" has a time to go by.
export async function writeStartedMessage(
  tx: WriteTx<TasksScope>,
  parts: Pick<TaskParts, 'messages'>,
  task: TaskItem,
  start: TellStart,
): Promise<void> {
  await parts.messages.deliver(tx.wired, start.threadID, 'started', {
    key: `started/${start.runID}`,
    value: {
      hasEarlier: start.earlierAtMs !== null,
      sinceMs: start.earlierAtMs ?? task.created_at_ms,
      atMs: tx.nowMs,
    },
    copies: [],
    wake: false,
  });
}
