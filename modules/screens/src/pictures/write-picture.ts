import { FILE_SUBJECT_TYPE } from '@heynixie/files';
import type { SubjectRef } from '@heynixie/kernel';
import { SCREEN_KINDS, SCREEN_TYPE } from '../constants.ts';
import type { Block } from '../events/constants.ts';
import type { ScreensParts, ScreensWrite } from '../types.ts';
import type { StagedPicture } from './stage-picture.ts';

type Picture = Extract<StagedPicture, { readonly kind: 'staged' }> & {
  readonly fit: 'whole' | 'fill';
};

// Keeps the copy in an event of its own. Forgetting the file it was made from takes both, and leaves
// whatever else the screen shows.
export async function writePicture(
  tx: ScreensWrite,
  parts: Pick<ScreensParts, 'files' | 'options'>,
  screen: SubjectRef,
  picture: Picture,
): Promise<Block> {
  const library = parts.options.library;
  const isPhoto = library === null ? false : await library.isPhoto(tx.wired, picture.originalID);
  const original = { type: FILE_SUBJECT_TYPE, id: picture.originalID };

  await parts.files.save(
    tx.wired,
    { staged: picture.fileID },
    { copies: [screen, original], isListed: false },
  );

  const kept = await tx.append({
    kind: SCREEN_KINDS.pictureKept,
    subject: { type: SCREEN_TYPE, id: screen.id },
    references: [{ role: 'copies', target: original }],
    clear: { fileID: picture.fileID, isPhoto },
    payload: { originalID: picture.originalID },
  });

  return { kind: 'picture', fileID: picture.fileID, fit: picture.fit, keptID: kept.eventID };
}
