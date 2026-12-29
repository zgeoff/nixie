import { expect, test } from 'bun:test';
import { startNotebookTestHost } from '../test-utils/start-notebook-test-host.ts';

test('it counts the notes that link to each item, disputes and supersedes apart, up to 25', async () => {
  const ctx = await startNotebookTestHost();
  const letter = await ctx.writeLetter();
  const other = await ctx.writeLetter();

  const jobs = await ctx.asAssistant('notebook.write', {
    title: 'Jobs',
    checklist: Array.from({ length: 24 }, (_, index) => ({ text: String(index) })),
  });

  const link = { fromNoteID: jobs.noteID, to: letter } as const;

  for (let item = 1; item <= 24; item += 1) {
    await ctx.asAssistant('notebook.link', { ...link, item, type: 'disputes' });
  }

  await ctx.asAssistant('notebook.link', { ...link, type: 'disputes' });
  await ctx.asAssistant('notebook.link', { ...link, type: 'supersedes' });

  const linking = await ctx.readLinksTo('assistant', [letter.id, other.id], 'letters.letter');

  expect(
    Array.from(linking, ([id, found]) => ({ ...found, id, notes: found.notes.length })),
  ).toStrictEqual([{ id: letter.id, notes: 25, total: 26, disputes: 1, supersedes: 1 }]);
});

test('it gives the assistant and owner the same links from an own note', async () => {
  const ctx = await startNotebookTestHost();
  const letter = await ctx.writeLetter();

  const note = await ctx.asAssistant('notebook.write', {
    title: 'A surprise',
    body: 'The letter was a gift.',
    isPrivate: true,
  });

  await ctx.asAssistant('notebook.link', {
    fromNoteID: note.noteID,
    to: letter,
    type: 'disputes',
  });

  const forAssistant = await ctx.readLinksTo('assistant', [letter.id], 'letters.letter');
  const forYou = await ctx.readLinksTo('owner', [letter.id], 'letters.letter');

  expect([forAssistant.get(letter.id)?.notes, forYou.get(letter.id)?.notes]).toStrictEqual([
    [{ noteID: note.noteID, title: 'A surprise', item: null, type: 'disputes' }],
    [{ noteID: note.noteID, title: 'A surprise', item: null, type: 'disputes' }],
  ]);
});

test('it gives each note that links to an item with its title', async () => {
  const ctx = await startNotebookTestHost();
  const letter = await ctx.writeLetter();

  const note = await ctx.asAssistant('notebook.write', {
    title: 'Why the letter is wrong',
    body: 'It names the wrong day.',
  });

  await ctx.asAssistant('notebook.link', {
    fromNoteID: note.noteID,
    to: letter,
    type: 'disputes',
  });

  const linking = await ctx.readLinksTo('assistant', [letter.id], 'letters.letter');

  expect(linking.get(letter.id)?.notes).toStrictEqual([
    { noteID: note.noteID, title: 'Why the letter is wrong', item: null, type: 'disputes' },
  ]);
});
