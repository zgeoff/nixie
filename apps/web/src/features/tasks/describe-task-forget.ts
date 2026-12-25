import type { ForgetDescription, ReadAct, SubjectRef } from '../../system/modules/types.ts';
import { TASK_SUBJECT_TYPE } from './constants.ts';

// What goes with a task that you forget.
export async function describeTaskForget(
  subject: SubjectRef,
  read: ReadAct,
): Promise<ForgetDescription<'tasks'> | null> {
  if (subject.type !== TASK_SUBJECT_TYPE) {
    return null;
  }

  const task = await read('tasks.read', { taskID: subject.id });

  const sentences = [
    ...(task.endedAtMs === null ? ['It stops first, and nothing starts it again.'] : []),
    'Its brief, everything it read and said, and its reports go, also from the conversation.',
    ...(task.waitedForBy.length === 0
      ? []
      : [
          `${task.waitedForBy.map((asker) => asker.name).join(', ')} no longer waits for its answer.`,
        ]),
  ];

  return { lines: sentences.map((sentence) => ({ sentence, items: [] })) };
}
