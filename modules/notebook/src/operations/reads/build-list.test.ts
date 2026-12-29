import { expect, test } from 'bun:test';
import type { SubjectID } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { startNotebookTestHost } from '../../test-utils/start-notebook-test-host.ts';

test('it lists 20 a page by the last edit, both ways, and a retire moves nothing', async () => {
  const ctx = await startNotebookTestHost();

  const ids: SubjectID<'notebook.note'>[] = [];

  for (let count = 0; count < 22; count += 1) {
    const note = await ctx.asAssistant('notebook.write', { title: String(count), body: 'x' });

    ids.push(note.noteID);
    ctx.clock.advance(1000);
  }

  const [first, second, third] = ids;

  invariant(
    first !== undefined && second !== undefined && third !== undefined,
    'the notes are written',
  );

  await ctx.asAssistant('notebook.retire', { noteID: first });
  await ctx.asAssistant('notebook.restore', { noteID: first });

  const newest = await ctx.asAssistant('notebook.list', {});

  // the last note of the page goes before the next page is read
  await ctx.asOwner('notebook.forget', { noteID: third });

  const rest = await ctx.asAssistant('notebook.list', { after: newest.next ?? '' });
  const oldest = await ctx.asAssistant('notebook.list', { order: 'oldest' });

  expect({
    newest: newest.notes.map((note) => note.noteID),
    rest: rest.notes.map((note) => note.noteID),
    next: rest.next,
    oldest: oldest.notes[0]?.noteID,
  }).toStrictEqual({
    newest: ids.toReversed().slice(0, 20),
    rest: [second, first],
    next: null,
    oldest: first,
  });
});

test('it fills a page with the notes it can read, past one that is damaged', async () => {
  const ctx = await startNotebookTestHost({ hasDamage: true });

  const ids: SubjectID<'notebook.note'>[] = [];

  for (let count = 0; count < 21; count += 1) {
    const note = await ctx.asAssistant('notebook.write', { title: String(count), body: 'x' });

    ids.push(note.noteID);
    ctx.clock.advance(1000);
  }

  await ctx.damageNote(ids[20] ?? '');

  const listed = await ctx.asAssistant('notebook.list', {});

  expect({ ids: listed.notes.map((note) => note.noteID), next: listed.next }).toStrictEqual({
    ids: ids.toReversed().slice(1),
    next: null,
  });
});

test('it reads a damaged note as unknown everywhere, and hides no other note behind it', async () => {
  const ctx = await startNotebookTestHost({ hasDamage: true });
  const bad = await ctx.asAssistant('notebook.write', { title: 'Beds', body: 'beans' });
  const good = await ctx.asAssistant('notebook.write', { title: 'Rows', body: 'beans' });

  const link = { fromNoteID: good.noteID, type: 'cites' } as const;

  await ctx.asAssistant('notebook.link', {
    ...link,
    to: { type: 'notebook.note', id: bad.noteID },
  });

  const letter = await ctx.writeLetter();

  await ctx.asAssistant('notebook.link', { fromNoteID: bad.noteID, to: letter, type: 'cites' });
  await ctx.damageNote(bad.noteID);
  await ctx.restart();

  const noteID = bad.noteID;

  const listed = await ctx.asOwner('notebook.list', {});
  const found = await ctx.asAssistant('notebook.find', { query: 'beans' });
  const linked = await ctx.asAssistant('notebook.read', { noteID: good.noteID });

  await ctx.forgetLetter(letter);

  const broken = await ctx.asOwner('notebook.list-broken-links', {});

  const refused = [
    await ctx.asAssistantRefused('notebook.read', { noteID }),
    await ctx.asOwnerRefused('notebook.versions', { noteID }),
    await ctx.asAssistantRefused('notebook.walk', { noteID }),
    await ctx.asOwnerRefused('notebook.forget', { noteID }),
    await ctx.asAssistantRefused('notebook.unlink', {
      fromNoteID: noteID,
      to: letter.id,
      type: 'cites',
    }),
    await ctx.asAssistantRefused('notebook.edit', { noteID, append: 'x' }),
    await ctx.asAssistantRefused('notebook.edit-checklist', {
      noteID,
      version: 1,
      changes: [{ check: 1 }],
    }),
    await ctx.asAssistantRefused('notebook.retire', { noteID }),
    await ctx.asAssistantRefused('notebook.restore', { noteID }),
    await ctx.asAssistantRefused('notebook.link', {
      fromNoteID: noteID,
      item: 1,
      to: { type: 'notebook.note', id: good.noteID },
      type: 'cites',
    }),
  ];

  const target = await ctx.asAssistantRefused('notebook.link', {
    fromNoteID: good.noteID,
    to: { type: 'notebook.note', id: noteID },
    type: 'supersedes',
  });

  expect({
    listed: listed.notes.map((note) => note.noteID),
    found: found.notes.map((note) => note.noteID),
    linked: linked.kind === 'note' ? linked.links?.map((shown) => shown.title) : null,
    broken,
    refused,
    target,
  }).toStrictEqual({
    listed: [good.noteID],
    found: [good.noteID],
    linked: [null],
    broken: { links: [], total: 0 },
    refused: refused.map(() => ({ kind: 'not-found' })),
    target: { kind: 'no-target' },
  });
});

test('it retires the other due notes when one is damaged', async () => {
  const ctx = await startNotebookTestHost({ hasDamage: true });

  const retireAt = ctx.clock.now();

  const bad = await ctx.asAssistant('notebook.write', { title: 'Beds', body: 'x', retireAt });
  const good = await ctx.asAssistant('notebook.write', { title: 'Rows', body: 'x', retireAt });

  await ctx.damageNote(bad.noteID);
  await ctx.retireDue();

  const listed = await ctx.asAssistant('notebook.list', { include: 'all' });

  expect(
    Object.fromEntries(listed.notes.map((note) => [note.noteID, note.isRetired])),
  ).toStrictEqual({ [good.noteID]: true });
});

test.each([
  [undefined, ['Fern', 'Moss']],
  [true, ['Moss']],
  [false, ['Fern']],
] as const)('it lists the notes selected by isPrivate=%p', async (isPrivate, titles) => {
  const ctx = await startNotebookTestHost();

  await ctx.asAssistant('notebook.write', { title: 'Fern', body: 'Grows in shade.' });

  await ctx.asAssistant('notebook.write', {
    title: 'Moss',
    body: 'Grows on stone.',
    isPrivate: true,
  });

  const input = isPrivate === undefined ? {} : { isPrivate };

  const listed = await ctx.asOwner('notebook.list', input);

  expect(listed.notes.map((note) => note.title).toSorted()).toStrictEqual([...titles]);
});
