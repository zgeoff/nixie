import type { FileOrigin, ListedFile, ReadAct } from '../../system/modules/types.ts';
import { describeTaskThread } from './describe-task-thread.ts';
import { formatTaskSubject } from './format-task-subject.ts';

// The task whose thread the file is in, with a link to its page also once it is forgotten. null for a
// file of any other thread.
export async function describeTaskFile(
  file: ListedFile,
  read: ReadAct,
): Promise<FileOrigin | null> {
  const threadID = file.threadID;
  const [area, taskID] = threadID?.split('/') ?? [];

  if (threadID === null || area !== 'tasks' || taskID === undefined) {
    return null;
  }

  const thread = await describeTaskThread({ threadID, atMs: null }, read);

  return thread === null
    ? { label: `From ${formatTaskSubject(null)}`, to: `/tasks/${encodeURIComponent(taskID)}` }
    : { ...thread, label: `From ${thread.label}` };
}
