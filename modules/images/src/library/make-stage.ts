import type { FileAsker, Files } from '@heynixie/files';
import { IMAGE_LIMITS } from '../constants.ts';
import { convertToPNG } from '../pictures/convert-to-png.ts';
import type { StagedPicture } from '../types.ts';

export type StagePicture = (bytes: Uint8Array, asker?: FileAsker) => Promise<StagedPicture>;

// Makes any picture one that the library keeps: a PNG of at most 2,048 pixels on its long side. Outside
// a transaction, as in a prepare.
export function makeStage(files: Pick<Files, 'stage'>): StagePicture {
  return async (bytes, asker) => {
    const png = await convertToPNG(bytes, { longEdge: IMAGE_LIMITS.importLongEdge });

    if (png.kind === 'unreadable') {
      return png;
    }

    const file = { name: 'picture.png', mediaType: 'image/png', bytes: png.bytes };

    const staged = await files.stage(file, asker);

    return { kind: 'staged', staged: staged.staged, size: png.size };
  };
}
