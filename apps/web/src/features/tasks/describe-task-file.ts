import type { FileOrigin, ListedFile, ReadAct } from '../../system/modules/types.ts';
import { nameTaskSubject } from './name-task-subject.ts';

// The task whose thread the file is in. null for a file of any other thread.
export async function describeTaskFile(
  file: ListedFile,
  read: ReadAct,
): Promise<FileOrigin | null> {
  const [area, taskID] = file.threadID?.split('/') ?? [];

  if (area !== 'tasks' || taskID === undefined) {
    return null;
  }

  const name = await nameTaskSubject({ type: 'tasks.task', id: taskID }, read);

  return { label: `From ${name}`, to: `/tasks/${encodeURIComponent(taskID)}` };
}
