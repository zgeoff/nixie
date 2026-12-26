import type { ReadAct, SubjectRef } from '../../system/modules/types.ts';
import { formatTaskSubject } from './format-task-subject.ts';

// A task a question or an activity row names, by its name in Tasks.
export async function nameTaskSubject(subject: SubjectRef, read: ReadAct): Promise<string> {
  const listed = await read('tasks.list', { include: 'all' });

  const task = listed.tasks.find((candidate) => candidate.taskID === subject.id);

  return formatTaskSubject(task?.name ?? null);
}
