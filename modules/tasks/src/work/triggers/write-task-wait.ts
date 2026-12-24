import type { ApplyTx } from '@heynixie/kernel';
import type { When } from '@heynixie/threads';
import { TASK_SUBJECT_TYPE } from '../../constants.ts';
import type { TasksScope } from '../../types.ts';
import { pickActionNames } from '../choice/pick-action-names.ts';
import { pickWaitOperations } from '../choice/pick-wait-operations.ts';
import { readHeldUses } from '../choice/read-held-uses.ts';
import { TASK_KINDS } from '../constants.ts';
import type { TaskItem, TaskParts } from '../types.ts';

// Sets what the task waits for, under the task's ID, in place of what it waited for. It returns why that
// is refused, or null.
export async function writeTaskWait(
  tx: ApplyTx<TasksScope, never>,
  parts: TaskParts,
  task: TaskItem,
  when: When,
): Promise<string | null> {
  const subject = { type: TASK_SUBJECT_TYPE, id: task.task_id } as const;
  const triggers = parts.options.listTriggers();

  const set = await parts.waits.set(tx.wired, {
    key: task.task_id,
    when,
    cause: tx.action.cause,
    onlyUses: await readHeldUses(tx, parts, task.definition),
    copies: [subject],
    ...pickWaitOperations(pickActionNames(task.definition), triggers),
  });

  if (set.kind === 'refused') {
    return set.reason;
  }

  await tx.append({ kind: TASK_KINDS.waitSet, subject, clear: { waitID: set.waitID } });

  return null;
}
