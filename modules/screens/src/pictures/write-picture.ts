import type { SubjectRef } from '@heynixie/kernel';
import { SCREEN_KINDS, SCREEN_TYPE } from '../constants.ts';
import type { Block } from '../events/constants.ts';
import type { ScreensApply, ScreensParts } from '../types.ts';
import { readOriginals } from './read-originals.ts';
import type { StagedPicture } from './stage-picture.ts';

type Picture = Extract<StagedPicture, { readonly kind: 'staged' }> & {
  readonly fit: 'whole' | 'fill';
};

// Keeps the copy in an event of its own. Forgetting what it was made from takes both, and leaves
// whatever else the screen shows.
export async function writePicture(
  tx: ScreensApply,
  parts: Pick<ScreensParts, 'files' | 'options'>,
  screen: SubjectRef,
  picture: Picture,
): Promise<Block> {
  const library = parts.options.library;
  const isPhoto = library === null ? false : await library.isPhoto(tx, picture.originalID);

  const originals = await readOriginals(tx, { files: parts.files, library }, picture.originalID);

  await parts.files.save(
    tx.wired,
    { staged: picture.fileID },
    { copies: [screen, ...originals], isListed: false },
  );

  const kept = await tx.append({
    kind: SCREEN_KINDS.pictureKept,
    subject: { type: SCREEN_TYPE, id: screen.id },
    copies: originals,
    clear: { fileID: picture.fileID },
    payload: { originalID: picture.originalID, isPhoto },
  });

  return { kind: 'picture', fileID: picture.fileID, fit: picture.fit, keptID: kept.eventID };
}
