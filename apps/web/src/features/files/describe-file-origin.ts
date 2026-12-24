import type { FileOrigin, ListedFile } from '../../system/modules/types.ts';
import { CODE_RUN_SUBJECT_TYPE, MESSAGE_SUBJECT_TYPE } from './constants.ts';

// What made the file, as the file's own record says it.
export function describeFileOrigin(file: ListedFile): Promise<FileOrigin | null> {
  const labels = new Map([
    [CODE_RUN_SUBJECT_TYPE, 'A code run wrote it'],
    [MESSAGE_SUBJECT_TYPE, 'It came with a message'],
  ]);

  const label = labels.get(file.madeWith?.type ?? '');
  const origin = label === undefined ? null : { label };

  return Promise.resolve(origin);
}
