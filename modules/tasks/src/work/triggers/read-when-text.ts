import type { ReadTx } from '@heynixie/kernel';
import type { When } from '@heynixie/threads';
import type { TasksScope } from '../../types.ts';
import type { TaskParts } from '../types.ts';

// What a task waits for, in words, or as the trigger is named while nothing offers it.
export async function readWhenText(
  tx: ReadTx<TasksScope>,
  parts: Pick<TaskParts, 'waits'>,
  when: When,
): Promise<string> {
  const text = await parts.waits.describe(tx.wired, when);

  return text ?? when.on;
}
