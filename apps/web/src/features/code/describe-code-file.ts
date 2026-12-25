import type { FileOrigin, ListedFile, ReadAct } from '../../system/modules/types.ts';
import { CODE_RUN_SUBJECT_TYPE } from './constants.ts';
import { describeFileTaken } from './describe-file-taken.ts';
import { readRunFiles } from './read-run-files.ts';

// The code run that wrote the file, and what a forget of the file takes with it. null for any other
// file.
export async function describeCodeFile(
  file: ListedFile,
  read: ReadAct,
): Promise<FileOrigin | null> {
  if (file.madeWith?.type !== CODE_RUN_SUBJECT_TYPE) {
    return null;
  }

  const made = await readRunFiles(file.madeWith, read);

  return { label: 'A code run wrote it', forgetNote: describeFileTaken(made) };
}
