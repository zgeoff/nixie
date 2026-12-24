import type { JsonObject } from '@heynixie/kernel';
import { z } from 'zod';
import { HOUR_MS, STORY_START_MS } from './constants.ts';
import type { StoryNixie, StoryPart } from './types.ts';

// Notes and a checklist that the assistant wrote, changed, linked, unlinked, read, retired and
// restored, one of them private. One retires on its date. The user opens the private one, and forgets
// another.
export const NOTEBOOK_STORY: StoryPart = {
  feature: 'notebook',
  write: async (nixie) => {
    const beds = await writeNote(nixie, {
      title: 'Bed plan',
      body: 'Peas along the north fence.',
      tags: ['beds', 'peas'],
    });

    const jobs = await writeNote(nixie, {
      title: 'Spring jobs',
      checklist: [
        { text: 'Lime the soil', section: 'Soil' },
        { text: 'Order seed', detail: 'Kale' },
      ],
    });

    const frost = await writeNote(nixie, {
      title: 'Last frost',
      body: 'Late in April.',
      retireOn: '2026-06-01',
    });

    const gift = await writeNote(nixie, { title: 'Birthday trowel', body: 'Behind the shed.' });

    const party = await writeNote(nixie, {
      title: 'Surprise party',
      body: 'In the orchard.',
      tags: ['party'],
      isPrivate: true,
    });

    const notes = { beds, jobs, frost, gift, party };

    await writeEdits(nixie, notes);
    await writeLinks(nixie, notes);
    await writeStates(nixie, notes);

    for (const noteID of [beds, jobs, party]) {
      nixie.addRead({ operation: 'notebook.read', input: { noteID, showPrivate: true } });
    }

    nixie.addRead({ operation: 'notebook.versions', input: { noteID: beds } });
  },
  reads: [
    { operation: 'notebook.list', input: { include: 'all' } },
    { operation: 'notebook.find', input: { query: 'beans' } },
    { operation: 'notebook.list-broken-links', input: { showPrivate: true } },
  ],
};

const written = z.object({ noteID: z.string() });

async function writeNote(nixie: StoryNixie, note: JsonObject): Promise<string> {
  const output = await nixie.actAs('assistant', 'notebook.write', note);

  return written.parse(output).noteID;
}

type NoteName = 'beds' | 'jobs' | 'frost' | 'gift' | 'party';

type NoteIDs = Readonly<Record<NoteName, string>>;

async function writeEdits(nixie: StoryNixie, notes: NoteIDs): Promise<void> {
  await act(nixie, 'notebook.edit', {
    noteID: notes.beds,
    version: 1,
    body: 'Beans along the north fence.',
    tags: [],
  });

  await act(nixie, 'notebook.edit', { noteID: notes.beds, append: ' Peas in autumn.' });

  await act(nixie, 'notebook.edit', {
    noteID: notes.frost,
    version: 1,
    retireAt: null,
  });

  await act(nixie, 'notebook.edit-checklist', {
    noteID: notes.jobs,
    version: 1,
    changes: [{ add: 'Dig the pond' }, { check: 2 }],
  });
}

async function act(nixie: StoryNixie, operation: string, input: JsonObject): Promise<void> {
  await nixie.actAs('assistant', operation, input);
}

async function writeLinks(nixie: StoryNixie, notes: NoteIDs): Promise<void> {
  const link = async (
    from: NoteName,
    to: NoteName,
    more: Readonly<Record<string, string | number>>,
  ): Promise<void> => {
    await act(nixie, 'notebook.link', {
      fromNoteID: notes[from],
      to: { type: 'notebook.note', id: notes[to] },
      ...more,
    });
  };

  await link('beds', 'frost', { type: 'cites', reason: 'The beans want a warm week.' });
  await link('beds', 'gift', { type: 'cites' });
  await link('jobs', 'beds', { type: 'part-of', item: 1 });
  await link('party', 'gift', { type: 'related', reason: 'The trowel is for the party.' });

  await act(nixie, 'notebook.link', {
    fromNoteID: notes.frost,
    to: { type: 'threads.thread', id: 'conversation' },
    type: 'cites',
  });

  await act(nixie, 'notebook.unlink', {
    fromNoteID: notes.frost,
    to: { type: 'threads.thread', id: 'conversation' },
    type: 'cites',
  });
}

const DAY_MS = 24 * HOUR_MS;

async function writeStates(nixie: StoryNixie, notes: NoteIDs): Promise<void> {
  await act(nixie, 'notebook.read', { noteID: notes.beds });
  await act(nixie, 'notebook.retire', { noteID: notes.frost });
  await act(nixie, 'notebook.restore', { noteID: notes.frost });

  const rain = await writeNote(nixie, {
    title: 'Rain butt',
    body: 'Empty until June.',
    retireAt: STORY_START_MS + 400 * DAY_MS,
  });

  await act(nixie, 'notebook.edit', {
    noteID: rain,
    version: 1,
    retireOn: '2026-04-01',
  });

  nixie.advance(60 * DAY_MS);

  await nixie.runWorker('notebook.retire-due');
  await nixie.act('notebook.open-private', { noteID: notes.party });
  await nixie.act('notebook.forget', { noteID: notes.gift, version: 1 });
}
