import type { SubjectRef, WriteTx } from '@heynixie/kernel';
import type { When } from '@heynixie/threads';
import { TASK_SUBJECT_TYPE } from '../../constants.ts';
import type { TasksScope } from '../../types.ts';
import { pickActionNames } from '../choice/pick-action-names.ts';
import { pickHeldUses } from '../choice/pick-held-uses.ts';
import { pickWaitOperations } from '../choice/pick-wait-operations.ts';
import { readTriggerNames } from '../choice/read-trigger-names.ts';
import { TASK_KINDS } from '../constants.ts';
import type { TaskItem, TaskParts } from '../types.ts';

export interface AskedWait {
  readonly when: When;

  // The cause of the action that asked for it.
  readonly cause: readonly SubjectRef[];
}

// Sets what the task waits for, under the task's ID, in place of what it waited for. It returns why that
// is refused, or null.
export async function writeTaskWait(
  tx: WriteTx<TasksScope>,
  parts: Pick<TaskParts, 'options' | 'waits'>,
  task: TaskItem,
  asked: AskedWait,
): Promise<string | null> {
  const subject = { type: TASK_SUBJECT_TYPE, id: task.task_id } as const;
  const names = pickActionNames(task.definition);

  const set = await parts.waits.set(tx.wired, {
    key: task.task_id,
    when: asked.when,
    cause: asked.cause,
    onlyUses: pickHeldUses(parts, task.definition),
    subjects: [subject],
    ...pickWaitOperations(names, readTriggerNames(parts), parts.options.time),
  });

  if (set.kind === 'refused') {
    return set.reason;
  }

  await tx.append({ kind: TASK_KINDS.waitSet, subject, clear: { waitID: set.waitID } });

  return null;
}
