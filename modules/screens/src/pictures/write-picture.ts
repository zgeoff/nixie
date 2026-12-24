import { FILE_SUBJECT_TYPE } from '@heynixie/files';
import type { SubjectRef } from '@heynixie/kernel';
import type { PictureClear } from '../events/constants.ts';
import type { ScreensParts, ScreensWrite } from '../types.ts';
import type { StagedPicture } from './stage-picture.ts';

type Picture = Extract<StagedPicture, { readonly kind: 'staged' }>;

// Keeps the copy, which goes when its original does.
export async function writePicture(
  tx: ScreensWrite,
  parts: Pick<ScreensParts, 'files' | 'options'>,
  screen: SubjectRef,
  picture: Picture,
): Promise<PictureClear> {
  const library = parts.options.library;
  const isPhoto = library === null ? false : await library.isPhoto(tx.wired, picture.originalID);

  await parts.files.save(
    tx.wired,
    { staged: picture.fileID },
    { copies: [screen, { type: FILE_SUBJECT_TYPE, id: picture.originalID }], isListed: false },
  );

  return { fileID: picture.fileID, originalID: picture.originalID, isPhoto };
}
