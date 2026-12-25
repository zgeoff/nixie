import type { WriteTx } from '@heynixie/kernel';
import type { BrokenWait } from '@heynixie/threads';
import { TASK_SUBJECT_TYPE } from '../../constants.ts';
import type { TasksScope } from '../../types.ts';
import { TASK_KINDS } from '../constants.ts';
import { pickToldThreadID } from '../state/pick-told-thread-id.ts';
import { readTaskName } from '../state/read-task-name.ts';
import { readTask } from '../state/read-task.ts';
import type { TaskParts } from '../types.ts';
import { renderWaitBreak } from './render-wait-break.ts';

// Tells the conversation once for each time a task's wait breaks, and keeps why for the task's page.
export async function writeWaitBroken(
  tx: WriteTx<TasksScope>,
  parts: Pick<TaskParts, 'messages' | 'options'>,
  broken: BrokenWait,
): Promise<void> {
  const task = await readTask(tx, broken.key);

  if (task?.state !== 'open') {
    return;
  }

  const subject = { type: TASK_SUBJECT_TYPE, id: task.task_id } as const;

  const kept = await tx.append({
    kind: TASK_KINDS.waitBroken,
    subject,
    clear: { reason: broken.reason },
  });

  await parts.messages.deliver(tx.wired, parts.options.threadID, 'waitBroken', {
    key: `wait-broken/${kept.eventID}`,
    value: { name: await readTaskName(tx, task), reason: renderWaitBreak(broken.reason) },
    copies: [subject],
    wake: true,
    about: pickToldThreadID(task, null),
  });
}
