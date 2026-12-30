import { expect, test } from 'bun:test';
import { startNotebookTestHost } from '../../test-utils/start-notebook-test-host.ts';

function setupTest() {
  return startNotebookTestHost();
}

test('it answers a read of a note another agent made as for one that does not exist', async () => {
  const ctx = await setupTest();
  const written = await ctx.asJuniper('notebook.write', { title: 'Beds', body: 'Sow beans.' });
  const refused = await ctx.asAssistantRefused('notebook.read', { noteID: written.noteID });

  expect(refused).toStrictEqual({ kind: 'not-found' });
});

test('it lists only the notes within reach, and says whose each is', async () => {
  const ctx = await setupTest();

  await ctx.asJuniper('notebook.write', { title: 'Mine alone', body: 'Sow beans.' });
  await ctx.asJuniper('notebook.write', { title: 'For all', body: 'Water.', isSystem: true });
  await ctx.asAssistant('notebook.write', { title: 'Own', body: 'Weed.' });

  const listed = await ctx.asAssistant('notebook.list', {});
  const system = await ctx.asOwner('notebook.list', { whose: 'system' });

  expect([
    listed.notes.map((note) => [note.title, note.agentID, note.isSystem]).toSorted(),
    system.notes.map((note) => note.title),
  ]).toStrictEqual([
    [
      ['For all', 'juniper', true],
      ['Own', 'assistant', false],
    ],
    ['For all'],
  ]);
});

test('it shows a link to a note out of reach by its type alone', async () => {
  const ctx = await setupTest();
  const hidden = await ctx.asJuniper('notebook.write', { title: 'Beds', body: 'Sow beans.' });

  const shared = await ctx.asJuniper('notebook.write', {
    title: 'Plan',
    body: 'Water.',
    isSystem: true,
  });

  await ctx.asJuniper('notebook.link', {
    fromNoteID: shared.noteID,
    to: { type: 'notebook.note', id: hidden.noteID },
    type: 'related',
    reason: 'same bed',
  });

  const read = await ctx.asAssistant('notebook.read', { noteID: shared.noteID });
  const walked = await ctx.asAssistant('notebook.walk', { noteID: shared.noteID });

  expect([read.links, walked.records.length, walked.links]).toMatchObject([
    [{ to: { type: 'notebook.note' }, isHidden: true, title: null, isGone: false }],
    1,
    [{ to: { type: 'notebook.note' }, isHidden: true }],
  ]);
});

test('it refuses a link to a note out of reach as one that does not exist', async () => {
  const ctx = await setupTest();
  const hidden = await ctx.asJuniper('notebook.write', { title: 'Beds', body: 'Sow beans.' });
  const own = await ctx.asAssistant('notebook.write', { title: 'Plan', body: 'Water.' });

  const refused = await ctx.asAssistantRefused('notebook.link', {
    fromNoteID: own.noteID,
    to: { type: 'notebook.note', id: hidden.noteID },
    type: 'cites',
  });

  expect(refused).toStrictEqual({ kind: 'no-target' });
});

test('it lets every agent read a note that its maker marks system', async () => {
  const ctx = await setupTest();
  const written = await ctx.asJuniper('notebook.write', { title: 'Beds', body: 'Sow beans.' });

  await ctx.asJuniper('notebook.mark-system', {
    items: [{ noteID: written.noteID, version: 1 }],
    isSystem: true,
  });

  const read = await ctx.asAssistant('notebook.read', { noteID: written.noteID });

  expect(read).toMatchObject({ agentID: 'juniper', isSystem: true, version: 1 });
});

test('it refuses to make another agent note agent level', async () => {
  const ctx = await setupTest();

  const written = await ctx.asJuniper('notebook.write', {
    title: 'Beds',
    body: 'Sow beans.',
    isSystem: true,
  });

  const refused = await ctx.asAssistantRefused('notebook.mark-system', {
    items: [{ noteID: written.noteID, version: 1 }],
    isSystem: false,
  });

  expect(refused).toStrictEqual({ kind: 'not-own' });
});

test('it refuses to forget a system note another agent made', async () => {
  const ctx = await setupTest();

  const written = await ctx.asJuniper('notebook.write', {
    title: 'Beds',
    body: 'Sow beans.',
    isSystem: true,
  });

  const refused = await ctx.asAssistantRefused('notebook.forget', { noteID: written.noteID });

  expect(refused).toStrictEqual({ kind: 'not-own' });
});

test.each([
  ['the thread heard of nothing when its agent could not read the note', false, false],
  ['the thread heard of a system note', true, true],
])('it forgets a note so that %s', async (_name, isSystem, isHeard) => {
  const ctx = await setupTest();

  const written = await ctx.asJuniper('notebook.write', {
    title: 'Beds',
    body: 'Sow beans.',
    isSystem,
  });

  await ctx.asOwner('notebook.forget', { noteID: written.noteID });

  const payloads = await ctx.readThreadPayloads();

  expect(JSON.stringify(payloads).includes(written.shortID)).toBe(isHeard);
});
