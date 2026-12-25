import { STORY_MARK } from './constants.ts';
import { makePictureTools } from './make-picture-tools.ts';
import type { StoryPart } from './types.ts';

const DOLLARS = { '1024x1024': 0.07, '1536x1024': 0.06, '1024x1536': 0.06 };

// Connects a provider twice and disconnects another. The assistant draws, because you have no
// operation for it.
export const IMAGES_STORY: StoryPart = {
  feature: 'images',
  write: async (nixie) => {
    const pictures = makePictureTools(nixie);

    await nixie.act('images.connect', { provider: 'openai', key: 'the-first-orchard-key' });
    await nixie.act('images.connect', { provider: 'openai', key: 'the-second-orchard-key' });
    await nixie.act('images.connect', { provider: 'gemini', key: 'the-meadow-key' });

    await nixie.act('images.change-settings', {
      defaultProfile: 'orchard',
      profiles: {
        orchard: { provider: 'openai', model: 'orchard-paint', dollars: DOLLARS },
        meadow: { provider: 'gemini', model: 'meadow-paint', dollars: DOLLARS },
      },
    });

    const heron = await pictures.runFirstDrawing();

    await pictures.runTools([
      {
        name: 'images_draw',
        input: {
          prompt: `${STORY_MARK} The same heron asleep`,
          fromImageID: heron.imageID,
          profile: 'meadow',
        },
      },
      {
        name: 'images_draw',
        input: { prompt: `${STORY_MARK} The heron in a storm`, fromImageID: heron.imageID },
      },
    ]);

    await nixie.act('images.disconnect', { provider: 'gemini' });
  },
  reads: [
    { operation: 'images.list', input: {} },
    { operation: 'images.read-settings', input: {} },
    { operation: 'spending.list-charges', input: { tool: 'images.draw', period: 'day' } },
  ],
  dataKeys: ['payload.values.profiles', 'input.profiles'],
};
