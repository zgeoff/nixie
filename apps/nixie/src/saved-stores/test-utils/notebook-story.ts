import type { JsonObject, JsonValue } from '@heynixie/kernel';
import { z } from 'zod';
import type { StoryNixie, StoryPart } from './types.ts';
import { writeStoryStep } from './write-story-step.ts';

const version = z.object({ eventID: z.string() });
const versionList = z.object({ versions: z.tuple([version]) });

// Notes that were edited, linked to notes and to events, retired and forgotten, one of them private.
export const NOTEBOOK_STORY: StoryPart = {
  feature: 'notebook',
  write: async (nixie) => {
    const beds = await writeNote(nixie, {
      title: 'Bed plan',
      body: 'Peas along the north fence.',
      tags: ['beds', 'peas'],
    });

    const soil = await writeNote(nixie, { title: 'Soil test', body: 'A little too sour.' });
    const frost = await writeNote(nixie, { title: 'Last frost', body: 'Late in April.' });
    const gift = await writeNote(nixie, { title: 'Birthday trowel', body: 'Behind the shed.' });

    await writeNote(nixie, {
      title: 'Surprise party',
      body: 'In the orchard.',
      tags: ['party'],
      isPrivate: true,
    });

    await writeStoryStep(nixie, 'edited', 'notebook.edit', {
      noteID: beds,
      version: 1,
      body: 'Beans along the north fence.',
    });

    await writeStoryStep(nixie, 'edited', 'notebook.edit', {
      noteID: soil,
      title: 'Soil test in spring',
    });

    await writeStoryStep(nixie, 'edited', 'notebook.edit', {
      noteID: soil,
      tags: ['soil'],
      isPrivate: false,
    });

    await writeLink(nixie, {
      fromNoteID: beds,
      to: { kind: 'note', noteID: soil },
      type: 'cites',
      reason: 'The beans want lime.',
    });

    await writeLink(nixie, {
      fromNoteID: beds,
      to: { kind: 'note', noteID: frost },
      type: 'related',
    });

    await writeLink(nixie, {
      fromNoteID: beds,
      to: { kind: 'note', noteID: gift },
      type: 'related',
    });

    const read = await writeStoryStep(nixie, 'found', 'notebook.versions', { noteID: frost });

    const [frostVersion] = versionList.parse(read).versions;

    await writeLink(nixie, {
      fromNoteID: soil,
      to: { kind: 'event', eventID: frostVersion.eventID },
      type: 'disputes',
    });

    await writeLink(nixie, {
      fromNoteID: soil,
      to: { kind: 'event', eventID: frostVersion.eventID },
      type: 'cites',
      reason: 'Lime it after the frost.',
    });

    await writeLink(nixie, {
      fromNoteID: soil,
      to: { kind: 'event', eventID: 'b5f3c1de-0000-4000-8000-000000000001' },
      type: 'cites',
      reason: 'The lab sent it.',
    });

    await writeLink(nixie, {
      fromNoteID: soil,
      to: { kind: 'event', eventID: 'b5f3c1de-0000-4000-8000-000000000002' },
      type: 'related',
    });

    await writeStoryStep(nixie, 'retired', 'notebook.retire', { noteID: frost });
    await writeStoryStep(nixie, 'forgotten', 'notebook.forget', { noteID: gift, version: 1 });

    for (const noteID of [beds, soil]) {
      nixie.addRead({ operation: 'notebook.read', input: { noteID } });
    }

    nixie.addRead({ operation: 'notebook.versions', input: { noteID: beds } });
  },
  reads: [
    { operation: 'notebook.list', input: { include: 'all' } },
    { operation: 'notebook.find', input: { text: 'beans' } },
    { operation: 'notebook.find', input: { tag: 'beds' } },
  ],
};

const written = z.object({ noteID: z.string() });

async function writeNote(nixie: StoryNixie, note: JsonObject): Promise<JsonValue> {
  const output = await writeStoryStep(nixie, 'written', 'notebook.write', note);

  return written.parse(output).noteID;
}

async function writeLink(nixie: StoryNixie, link: JsonObject): Promise<void> {
  await writeStoryStep(nixie, 'linked', 'notebook.link', link);
}
