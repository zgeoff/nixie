import type { JsonValue } from '@heynixie/kernel';
import { z } from 'zod';
import { HOUR_MS } from './constants.ts';
import type { StoryNixie, StoryPart } from './types.ts';

// One place known by a name, one blocked, one that turned from blocked to known, one taken off and one
// forgotten.
export const PLACES_STORY: StoryPart = {
  feature: 'places',
  write: async (nixie) => {
    const seeds = await writeMarked(nixie, 'seeds.example');

    await nixie.act('places.rename', { placeID: seeds, name: 'The seed shop' });

    nixie.advance(HOUR_MS);

    await writePlace(nixie, 'places.block', '@weeds.example');

    const gate = await writePlace(nixie, 'places.block', '+447700900123');
    const shed = await writeMarked(nixie, 'shed.example');
    const hidden = await writeMarked(nixie, 'robin@hidden.example');

    await nixie.act('places.lift-block', { placeID: gate, becomes: 'known' });
    await nixie.act('places.remove', { placeID: shed });
    await nixie.act('kernel.forget', { subject: { type: 'places.place', id: hidden } });
  },
  reads: [
    { operation: 'places.list', input: {} },
    { operation: 'places.list', input: { covers: 'www.seeds.example' } },
  ],
};

const written = z.object({ placeID: z.string() });
const marked = z.object({ marked: z.tuple([written]) });

async function writeMarked(nixie: StoryNixie, place: string): Promise<JsonValue> {
  const answer = await nixie.act('places.mark', { places: [{ place }] });

  return marked.parse(answer).marked[0].placeID;
}

async function writePlace(nixie: StoryNixie, operation: string, place: string): Promise<JsonValue> {
  const answer = await nixie.act(operation, { place });

  return written.parse(answer).placeID;
}
