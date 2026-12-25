import type { JsonObject } from '@heynixie/kernel';
import type { StandInTool } from './create-stand-in.ts';

// The smallest picture, one point in size.
const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

// A tool of a stand-in that takes a tree and answers with what it was given, with what the test changes
// of its listing.
export function buildTool(listing: JsonObject = {}): StandInTool {
  return {
    listing: {
      name: 'prune',
      description: 'Prunes a tree.',
      inputSchema: { type: 'object', properties: { tree: { type: 'string' } } },
      ...listing,
    },
    answer: (call) => ({ content: [{ type: 'text', text: JSON.stringify(call.input) }] }),
  };
}

// A tool that answers with words and a picture.
export function buildPaintingTool(): StandInTool {
  return {
    listing: { name: 'paint', inputSchema: { type: 'object' } },
    answer: () => ({
      content: [
        { type: 'text', text: 'The orchard at noon.' },
        { type: 'image', data: PNG, mimeType: 'image/png' },
      ],
    }),
  };
}
