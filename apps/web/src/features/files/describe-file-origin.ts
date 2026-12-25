import type { FileOrigin, ListedFile } from '../../system/modules/types.ts';
import { MESSAGE_SUBJECT_TYPE } from '../../system/subjects/constants.ts';

// A message that brought the file, as the file's own record says it.
export function describeFileOrigin(file: ListedFile): Promise<FileOrigin | null> {
  const origin =
    file.madeWith?.type === MESSAGE_SUBJECT_TYPE ? { label: 'It came with a message' } : null;

  return Promise.resolve(origin);
}
