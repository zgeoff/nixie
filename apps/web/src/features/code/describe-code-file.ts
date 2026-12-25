import { PROGRAM_STAYS_TEXT } from '../../system/forget/constants.ts';
import type { FileOrigin, ListedFile } from '../../system/modules/types.ts';
import { CODE_RUN_SUBJECT_TYPE } from './constants.ts';

export function describeCodeFile(file: ListedFile): Promise<FileOrigin | null> {
  const origin =
    file.madeWith?.type === CODE_RUN_SUBJECT_TYPE
      ? {
          label: 'A code run wrote it',
          forgetNote:
            'Forgetting it forgets the whole code run: its output and every file it wrote.',
          stays: PROGRAM_STAYS_TEXT,
        }
      : null;

  return Promise.resolve(origin);
}
