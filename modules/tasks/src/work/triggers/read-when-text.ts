import type { ReadTx } from '@heynixie/kernel';
import type { When } from '@heynixie/threads';
import type { TasksScope } from '../../types.ts';
import type { TaskParts } from '../types.ts';

// What a task waits for, in words: the trigger's own for this wait, or else the trigger's description,
// or its name while nothing offers it.
export async function readWhenText(
  tx: ReadTx<TasksScope>,
  parts: Pick<TaskParts, 'options' | 'waits'>,
  when: When,
): Promise<string> {
  const text = await parts.waits.describe(tx.wired, when);

  const trigger = parts.options.listTriggers().find((one) => one.name === when.on);

  return text ?? trigger?.description ?? when.on;
}
