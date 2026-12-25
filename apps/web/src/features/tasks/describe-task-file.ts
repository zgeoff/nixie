import type { FileOrigin, ListedFile, ReadAct } from '../../system/modules/types.ts';
import { describeTaskThread } from './describe-task-thread.ts';

// The task whose thread the file is in. null for a file of any other thread.
export async function describeTaskFile(
  file: ListedFile,
  read: ReadAct,
): Promise<FileOrigin | null> {
  const thread =
    file.threadID === null ? null : await describeTaskThread({ threadID: file.threadID }, read);

  return thread === null ? null : { label: `From ${thread.label}`, to: thread.to };
}
