import type { JsonObject } from '@heynixie/kernel';
import { z } from 'zod';
import { HOUR_MS } from './constants.ts';
import type { StoryNixie, StoryPart } from './types.ts';

// An item with every label, one edited twice, one retired and restored, one pinned and unpinned, one
// that lapsed and one forgotten.
export const MEMORY_STORY: StoryPart = {
  feature: 'memory',
  write: async (nixie) => {
    const well = await writeItem(nixie, { text: 'The well freezes in January', subject: 'owner' });
    const item = await readFirstItem(nixie);

    const later = item.createdAtMs + HOUR_MS;

    const pump = await writeItem(nixie, {
      text: 'Wrap the pump before the first frost',
      subject: 'shared',
      from: [{ type: 'memory.item', id: well }],
      until: later + 9000 * HOUR_MS,
      gist: 'the pump in winter',
      topic: 'home/garden',
      triggers: ['first frost'],
      isPinned: true,
    });

    await nixie.act('memory.edit', {
      item: well,
      version: 1,
      text: 'The well freezes by December',
    });

    await nixie.act('memory.edit', {
      item: well,
      version: 2,
      from: [{ type: 'memory.item', id: pump }],
      until: later + 9000 * HOUR_MS,
      triggers: ['well'],
    });

    const shed = await writeItem(nixie, { text: 'I like the smell of the shed', subject: 'self' });

    await nixie.act('memory.retire', { item: shed, version: 1 });
    await nixie.act('memory.restore', { item: shed, version: 1 });
    await nixie.act('memory.pin', { item: shed, version: 1, isPinned: true });
    await nixie.act('memory.pin', { item: shed, version: 1, isPinned: false });

    const forgotten = await writeItem(nixie, {
      text: 'The party is in the orchard',
      subject: 'owner',
    });

    await nixie.act('memory.forget', { item: forgotten, version: 1 });

    await writeItem(nixie, { text: 'The gate sticks this week', subject: 'owner', until: later });

    nixie.advance(HOUR_MS);

    await nixie.runWorker('memory.lapse');
  },
  reads: [
    { operation: 'memory.recall', input: { includeRetired: true, includeHistory: true } },
    { operation: 'memory.recall', input: { query: 'well' } },
    { operation: 'memory.notices', input: {} },
    {
      operation: 'memory.context',
      input: { threadID: 'thread-1', text: 'Is the well safe after the first frost?', given: [] },
    },
  ],
};

const writtenItem = z.object({ itemID: z.string() });

async function writeItem(nixie: StoryNixie, item: JsonObject): Promise<string> {
  const written = await nixie.act('memory.remember', item);

  return writtenItem.parse(written).itemID;
}

const recalledItem = z.object({ createdAtMs: z.number() });
const recalledItems = z.object({ items: z.tuple([recalledItem]) });

// The part reads the story's clock from the item it just wrote, because another part may have moved
// the clock.
async function readFirstItem(nixie: StoryNixie): Promise<z.infer<typeof recalledItem>> {
  const recalled = await nixie.act('memory.recall', {});

  return recalledItems.parse(recalled).items[0];
}
