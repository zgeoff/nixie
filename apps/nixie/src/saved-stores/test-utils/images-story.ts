import type { ScriptedReply } from '@heynixie/agent/test-utils';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { STORY_MARK } from './constants.ts';
import type { StoryNixie, StoryPart } from './types.ts';

const DOLLARS = { '1024x1024': 0.07, '1536x1024': 0.06, '1024x1536': 0.06 };

// Connects and changes everything once, and brings a file in twice, so one copy can be forgotten. The
// assistant draws, because you have no operation for it.
export const IMAGES_STORY: StoryPart = {
  feature: 'images',
  write: async (nixie) => {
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

    await runTools(nixie, [
      { name: 'images_draw', input: { prompt: `${STORY_MARK} A heron in a pond` } },
    ]);

    // The model names a file by the short ID that a result showed it.
    const [heronFile] = /fle_\w+/u.exec(nixie.readLastSeen()) ?? [];

    const [heron] = await readImageIDs(nixie, 'drawn');

    invariant(heronFile !== undefined && heron !== undefined, 'the drawing has a file');

    await runTools(nixie, [
      {
        name: 'images_draw',
        input: {
          prompt: `${STORY_MARK} The same heron asleep`,
          fromImageID: heron,
          profile: 'meadow',
        },
      },
      {
        name: 'images_draw',
        input: { prompt: `${STORY_MARK} The heron in a storm`, fromImageID: heron },
      },
      { name: 'images_import', input: { fileID: heronFile } },
      { name: 'images_import', input: { fileID: heronFile } },
      { name: 'images_name', input: { imageID: heron, name: `${STORY_MARK} the heron` } },
      { name: 'images_pin', input: { imageID: heron } },
      { name: 'images_unpin', input: { imageID: heron } },
    ]);

    const [copy] = await readImageIDs(nixie, 'file');

    invariant(copy !== undefined, 'the library holds a copy');

    await nixie.act('images.forget', { imageID: copy });
    await nixie.act('images.disconnect', { provider: 'gemini' });
  },
  reads: [
    { operation: 'images.list', input: {} },
    { operation: 'images.read-settings', input: {} },
    { operation: 'spending.list-charges', input: { tool: 'images.draw', period: 'day' } },
  ],
  dataKeys: ['payload.values.profiles', 'input.profiles'],
};

// Asks the conversation for something, which its model does with these tools in one answer.
async function runTools(
  nixie: StoryNixie,
  toolUses: NonNullable<ScriptedReply['toolUses']>,
): Promise<void> {
  nixie.queueAnswers({ toolUses }, { text: 'Done.' });

  await nixie.act('conversation.post', { text: 'One more picture, please.' });
  await nixie.runWorker('threads.conversation-1');
}

const listedImage = z.object({ imageID: z.string(), origin: z.string() });
const imageList = z.object({ images: z.array(listedImage) });

async function readImageIDs(nixie: StoryNixie, origin: string): Promise<readonly string[]> {
  const listed = await nixie.act('images.list', {});

  return imageList
    .parse(listed)
    .images.filter((image) => image.origin === origin)
    .map((image) => image.imageID);
}
