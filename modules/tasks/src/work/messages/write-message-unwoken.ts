import type { WriteTx } from '@heynixie/kernel';
import { MESSAGE_SUBJECT_TYPE, TASK_SUBJECT_TYPE } from '../../constants.ts';
import type { TasksScope } from '../../types.ts';
import { TASK_KINDS } from '../constants.ts';
import type { TaskItem } from '../types.ts';

// Keeps that a message woke nobody, which the thread's own record of it doesn't say.
export async function writeMessageUnwoken(
  tx: WriteTx<TasksScope>,
  task: TaskItem,
  messageID: string,
): Promise<void> {
  await tx.append({
    kind: TASK_KINDS.messageUnwoken,
    subject: { type: TASK_SUBJECT_TYPE, id: task.task_id },
    references: [{ role: 'copies', target: { type: MESSAGE_SUBJECT_TYPE, id: messageID } }],
    clear: { messageID },
  });
}
