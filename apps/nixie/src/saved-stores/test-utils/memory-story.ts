import type { JsonObject } from '@heynixie/kernel';
import { z } from 'zod';
import { HOUR_MS, STORY_MARK, STORY_START_MS } from './constants.ts';
import type { StoryNixie, StoryPart } from './types.ts';

export const MEMORY_STORY: StoryPart = {
  feature: 'memory',
  write: async (nixie) => {
    const well = await writeItem(nixie, { text: 'The well freezes in January', subject: 'owner' });

    const later = STORY_START_MS + HOUR_MS;

    const pump = await writeItem(nixie, {
      text: 'Wrap the pump before the first frost',
      subject: 'shared',
      sourceIDs: [{ type: 'memory.item', id: well }],
      until: later + 9000 * HOUR_MS,
      gist: 'the pump in winter',
      topic: 'Farm/Pump',
      triggers: ['first frost'],
      isPinned: true,
    });

    await nixie.act('memory.edit', {
      itemID: well,
      version: 1,
      text: 'The well freezes by December',
    });

    await nixie.act('memory.edit', {
      itemID: well,
      version: 2,
      sourceIDs: [{ type: 'memory.item', id: pump }],
      until: later + 9000 * HOUR_MS,
      triggers: ['well'],
    });

    const shed = await writeItem(nixie, { text: 'I like the smell of the shed', subject: 'self' });

    await nixie.act('memory.move-topic', {
      from: { topic: 'Farm', subject: 'self' },
      to: { topic: 'Shed', subject: 'self' },
    });

    await nixie.act('memory.retire', { itemID: shed, version: 2 });
    await nixie.act('memory.restore', { itemID: shed, version: 2 });
    await nixie.act('memory.pin', { itemID: shed, version: 2, isPinned: true });
    await nixie.act('memory.pin', { itemID: shed, version: 2, isPinned: false });

    await writeItem(nixie, { text: 'The kettle whistles', subject: 'shared', isPinned: true });

    const forgotten = await writeItem(nixie, {
      text: 'The party is in the orchard',
      subject: 'owner',
    });

    await nixie.act('memory.forget', {
      items: [{ itemID: forgotten, version: 1, state: 'active' }],
    });

    await writeItem(nixie, { text: 'The gate sticks this week', subject: 'owner', until: later });

    nixie.advance(HOUR_MS);

    await nixie.runWorker('memory.lapse');
  },
  reads: [
    { operation: 'memory.recall', input: { includeRetired: true, includeHistory: true } },
    { operation: 'memory.recall', input: { query: 'well' } },
    { operation: 'memory.recall', input: { topics: true } },
    { operation: 'memory.recall', input: { topic: 'farm' } },
    { operation: 'memory.list', input: { state: 'active', includeHistory: true } },
    { operation: 'memory.list', input: { state: 'forgotten' } },
    { operation: 'memory.list-unused', input: { days: 1 } },
    { operation: 'memory.notices', input: {} },
    {
      operation: 'memory.context',
      input: {
        threadID: 'thread-1',
        epoch: 'start',
        opens: true,
        text: `Is the well safe after the ${STORY_MARK} first frost ${STORY_MARK}?`,
        given: [],
      },
    },
  ],
};

const writtenItem = z.object({ itemID: z.string() });

async function writeItem(nixie: StoryNixie, item: JsonObject): Promise<string> {
  const written = await nixie.act('memory.remember', {
    gist: 'a note about the farm',
    topic: 'Farm',
    sourceIDs: [{ type: 'threads.thread', id: 'conversation' }],
    ...item,
  });

  return writtenItem.parse(written).itemID;
}
