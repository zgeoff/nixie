import { FILE_SUBJECT_TYPE } from '@heynixie/files';
import type { SubjectRef } from '@heynixie/kernel';
import type { PictureLibrary, ScreensRead } from '../types.ts';

// What a copy of the file follows when something is forgotten: the file, the picture of the library
// that holds it, and what that picture came from. A forget takes one step along the copies, so a copy
// names them all.
export async function readOriginals(
  tx: Pick<ScreensRead, 'wired'>,
  library: Pick<PictureLibrary, 'readLineage'> | null,
  fileID: string,
): Promise<readonly SubjectRef[]> {
  const lineage = library === null ? [] : await library.readLineage(tx.wired, fileID);

  return [{ type: FILE_SUBJECT_TYPE, id: fileID }, ...lineage];
}
