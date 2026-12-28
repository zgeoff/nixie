import { expect, test } from 'bun:test';
import { forgetAndReadTraces } from '@heynixie/kernel/test-utils';
import { startNotebookTestHost } from '../../test-utils/start-notebook-test-host.ts';

async function setupTest() {
  const ctx = await startNotebookTestHost();
  const note = await ctx.asAssistant('notebook.write', { title: 'Beds', body: 'GARDENWORDS here' });

  await ctx.asAssistant('notebook.edit', { noteID: note.noteID, append: ' Weed.' });

  return { ...ctx, note };
}

test('it erases every version of a note and keeps the results that read it', async () => {
  const ctx = await setupTest();

  const noteID = ctx.note.noteID;

  await ctx.asAssistant('notebook.read', { noteID });
  await ctx.asAssistant('notebook.find', { query: 'gardenwords' });

  const traces = await forgetAndReadTraces(ctx.testHost(), {
    words: 'GARDENWORDS',
    forget: () => ctx.asOwner('notebook.forget', { noteID, version: 2 }),
  });

  const read = await ctx.asAssistantRefused('notebook.read', { noteID });
  const found = await ctx.asAssistant('notebook.find', { query: 'gardenwords' });

  expect({
    before: traces.before,
    after: traces.after,
    versions: traces.after.filter((trace) => trace.startsWith('log: notebook.')),
    read,
    found: found.notes,
  }).toStrictEqual({
    before: expect.arrayContaining(['log: notebook.note-written', 'log: notebook.note-edited']),
    after: expect.arrayContaining(['log: kernel.action-settled']),
    versions: [],
    read: { kind: 'not-found' },
    found: [],
  });
});

test('it leaves a result that opened another note only to filter it', async () => {
  const ctx = await setupTest();

  await ctx.asAssistant('notebook.write', { title: 'KEPTTITLE', body: 'Weed.', tags: ['garden'] });
  await ctx.asAssistant('notebook.list', { tags: ['garden'] });
  await ctx.asOwner('notebook.forget', { noteID: ctx.note.noteID });

  const text = await ctx.readOpenedText();

  expect(text.split('KEPTTITLE').length - 1).toBeGreaterThan(1);
});

test('it refuses a version that is not the current one, and a note that is gone', async () => {
  const ctx = await setupTest();

  const noteID = ctx.note.noteID;

  const stale = await ctx.asOwnerRefused('notebook.forget', { noteID, version: 1 });

  await ctx.asOwner('notebook.forget', { noteID });

  expect({ stale, gone: await ctx.asOwnerRefused('notebook.forget', { noteID }) }).toStrictEqual({
    stale: { kind: 'stale', version: 2 },
    gone: { kind: 'not-found' },
  });
});

test('it keeps a link from another note as gone, and drops the links of the note', async () => {
  const ctx = await setupTest();
  const other = await ctx.asAssistant('notebook.write', { title: 'Rows', body: 'Weed.' });

  const note = { type: 'notebook.note', id: ctx.note.noteID } as const;
  const back = { type: 'notebook.note', id: other.noteID } as const;

  await ctx.asAssistant('notebook.link', { fromNoteID: other.noteID, to: note, type: 'cites' });
  await ctx.asAssistant('notebook.link', { fromNoteID: note.id, to: back, type: 'cites' });
  await ctx.asOwner('notebook.forget', { noteID: ctx.note.noteID });

  const read = await ctx.asAssistant('notebook.read', { noteID: other.noteID });

  const links =
    read.kind === 'note'
      ? {
          links: read.links?.map((link) => ({
            to: link.to,
            title: link.title,
            isGone: link.isGone,
          })),
          linkCount: read.linkCount,
          linkedFrom: read.linkedFrom,
          linkedFromCount: read.linkedFromCount,
        }
      : null;

  expect(links).toStrictEqual({
    links: [{ to: note, title: null, isGone: true }],
    linkCount: 1,
    linkedFrom: [],
    linkedFromCount: 0,
  });
});

test('it tells the assistant that the user forgot a note, by its short ID alone', async () => {
  const ctx = await setupTest();
  const before = await ctx.readThreadPayloads();

  await ctx.asOwner('notebook.forget', { noteID: ctx.note.noteID });

  const after = await ctx.readThreadPayloads();

  const told = after.slice(before.length).join('\n');

  expect({
    shortID: told.includes(ctx.note.shortID),
    owner: told.includes('Robin'),
    title: told.includes('Beds'),
    noteID: told.includes(ctx.note.noteID),
  }).toStrictEqual({ shortID: true, owner: true, title: false, noteID: false });
});

test('it tells the assistant nothing when the assistant forgets a note', async () => {
  const ctx = await setupTest();
  const before = await ctx.readThreadPayloads();

  await ctx.asAssistant('notebook.forget', { noteID: ctx.note.noteID });

  const after = await ctx.readThreadPayloads();

  expect(after).toStrictEqual(before);
});
