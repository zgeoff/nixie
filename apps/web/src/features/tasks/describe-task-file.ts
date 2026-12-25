import type { ListedFile, Origin, ReadAct } from '../../system/modules/types.ts';
import { describeTaskThread } from './describe-task-thread.ts';
import { formatTaskSubject } from './format-task-subject.ts';

// The task whose thread the file is in. null for a file of any other thread.
export async function describeTaskFile(file: ListedFile, read: ReadAct): Promise<Origin | null> {
  const threadID = file.threadID;

  if (threadID?.startsWith('tasks/') !== true) {
    return null;
  }

  const thread = await describeTaskThread({ threadID, atMs: null }, read);

  return { ...thread, label: `From ${thread?.label ?? formatTaskSubject(null)}` };
}
