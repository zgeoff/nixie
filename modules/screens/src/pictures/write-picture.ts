import type { SubjectRef } from '@heynixie/kernel';
import { SCREEN_KINDS, SCREEN_TYPE } from '../constants.ts';
import type { Block } from '../events/constants.ts';
import type { ScreensApply, ScreensParts } from '../types.ts';
import type { StagedPicture } from './stage-picture.ts';

type Picture = Extract<StagedPicture, { readonly kind: 'staged' }> & {
  readonly fit: 'whole' | 'fill';
};

// Keep a private file for the screen, independent of the original.
export async function writePicture(
  tx: ScreensApply,
  parts: Pick<ScreensParts, 'files' | 'options'>,
  screen: SubjectRef,
  picture: Picture,
): Promise<Block> {
  const library = parts.options.library;
  const isPhoto = library === null ? false : await library.isPhoto(tx, picture.originalID);

  await parts.files.save(
    tx.wired,
    { staged: picture.fileID },
    { madeWith: screen, isListed: false },
  );

  const kept = await tx.append({
    kind: SCREEN_KINDS.pictureKept,
    subject: { type: SCREEN_TYPE, id: screen.id },

    clear: { fileID: picture.fileID },
    payload: { originalID: picture.originalID, isPhoto },
  });

  return { kind: 'picture', fileID: picture.fileID, fit: picture.fit, keptID: kept.eventID };
}
