import { FILE_SUBJECT_TYPE } from '@heynixie/files';
import type { Files } from '@heynixie/files';
import type { SubjectRef } from '@heynixie/kernel';
import type { PictureLibrary, ScreensRead } from '../types.ts';

export interface OriginalParts {
  readonly files: Pick<Files, 'readMadeWith'>;
  readonly library: Pick<PictureLibrary, 'readLineage'> | null;
}

// What a copy of the file follows when something is forgotten: the file, what it was made with, such
// as the message that brought it, the picture of the library that holds it, and what that picture came
// from. A forget takes one step along the copies, so a copy names them all.
export async function readOriginals(
  tx: Pick<ScreensRead, 'wired'>,
  parts: OriginalParts,
  fileID: string,
): Promise<readonly SubjectRef[]> {
  const madeWith = await parts.files.readMadeWith(tx.wired, fileID);

  const lineage = parts.library === null ? [] : await parts.library.readLineage(tx.wired, fileID);

  // The picture of the library is also what its file was made with.
  const isNamed = lineage.some(
    (source) => source.type === madeWith?.type && source.id === madeWith.id,
  );

  return [
    { type: FILE_SUBJECT_TYPE, id: fileID },
    ...(madeWith === null || isNamed ? [] : [madeWith]),
    ...lineage,
  ];
}
