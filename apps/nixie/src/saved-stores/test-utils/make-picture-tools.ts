import type { ScriptedReply } from '@heynixie/agent/test-utils';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { STORY_MARK } from './constants.ts';
import type { StoryNixie } from './types.ts';

interface FirstDrawing {
  readonly imageID: string;

  // The model names a file by the short ID that a result showed it.
  readonly shortFileID: string;
}

const listedImage = z.object({ imageID: z.string(), origin: z.string() });
const imageList = z.object({ images: z.array(listedImage) });

// What the parts of the images feature share. The assistant draws and keeps pictures, because you
// have no operation for it.
export function makePictureTools(nixie: StoryNixie) {
  // Has the conversation's model use these tools in one answer.
  const runTools = async (toolUses: NonNullable<ScriptedReply['toolUses']>): Promise<void> => {
    nixie.queueAnswers({ toolUses }, { text: 'Done.' });

    await nixie.act('conversation.post', { text: 'One more picture, please.' });
    await nixie.runWorker('threads.conversation-1');
  };

  const readImageIDs = async (origin: string): Promise<readonly string[]> => {
    const listed = await nixie.act('images.list', {});

    return imageList
      .parse(listed)
      .images.filter((image) => image.origin === origin)
      .map((image) => image.imageID);
  };

  return {
    runTools,
    readImageIDs,
    runFirstDrawing: async (): Promise<FirstDrawing> => {
      await runTools([
        { name: 'images_draw', input: { prompt: `${STORY_MARK} A heron in a pond` } },
      ]);

      const [shortFileID] = /fle_\w+/u.exec(nixie.readLastSeen()) ?? [];

      const [imageID] = await readImageIDs('drawn');

      invariant(shortFileID !== undefined && imageID !== undefined, 'the drawing has a file');

      return { imageID, shortFileID };
    },
  };
}
