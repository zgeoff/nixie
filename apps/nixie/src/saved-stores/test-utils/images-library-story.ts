import invariant from 'tiny-invariant';
import { STORY_MARK } from './constants.ts';
import { makePictureTools } from './make-picture-tools.ts';
import type { StoryPart } from './types.ts';

// Brings a file in twice, so one copy can be forgotten.
export const IMAGES_LIBRARY_STORY: StoryPart = {
  feature: 'images',
  name: 'images-library',
  write: async (nixie) => {
    const pictures = makePictureTools(nixie);

    await nixie.act('images.connect', { provider: 'openai', key: 'the-first-orchard-key' });

    const heron = await pictures.runFirstDrawing();

    await pictures.runTools([
      { name: 'images_import', input: { fileID: heron.shortFileID } },
      { name: 'images_import', input: { fileID: heron.shortFileID } },
      {
        name: 'images_name',
        input: { imageID: heron.imageID, name: `${STORY_MARK} the heron` },
      },
      { name: 'images_pin', input: { imageID: heron.imageID } },
      { name: 'images_unpin', input: { imageID: heron.imageID } },
    ]);

    const [copy] = await pictures.readImageIDs('file');

    invariant(copy !== undefined, 'the library holds a copy');

    await nixie.act('images.forget', { imageID: copy });
  },
  reads: [{ operation: 'images.list', input: {} }],
};
