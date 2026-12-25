import { z } from 'zod';
import type { StoryNixie } from './types.ts';

const written = z.object({ shortID: z.string() });

// Writes a memory of the user's, and returns the short ID that the model cites it by in a tool call.
export async function writeStorySource(nixie: Pick<StoryNixie, 'act'>): Promise<string> {
  const source = await nixie.act('memory.remember', {
    text: 'The shed is painted green.',
    subject: 'shared',
    gist: 'the colour of the shed',
    topic: 'Garden',
    sourceIDs: [{ type: 'threads.thread', id: 'conversation' }],
  });

  return written.parse(source).shortID;
}
