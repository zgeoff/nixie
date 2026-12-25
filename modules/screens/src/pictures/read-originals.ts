import { FILE_SUBJECT_TYPE } from '@heynixie/files';
import type { SubjectRef } from '@heynixie/kernel';
import type { PictureLibrary, ScreensRead } from '../types.ts';

// What a copy of the file follows when something is forgotten: the file, and the picture of the
// library that holds it. A forget takes one step along the copies, so a copy names both.
export async function readOriginals(
  tx: Pick<ScreensRead, 'wired'>,
  library: Pick<PictureLibrary, 'readImage'> | null,
  fileID: string,
): Promise<readonly SubjectRef[]> {
  const image = library === null ? null : await library.readImage(tx.wired, fileID);
  const file = { type: FILE_SUBJECT_TYPE, id: fileID };

  return image === null ? [file] : [file, image];
}
