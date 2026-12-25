import { expect, test } from 'bun:test';
import { startNotebookTestHost } from '../test-utils/start-notebook-test-host.ts';

test('it counts the notes that dispute and replace each item, and leaves out an item that no note argues with', async () => {
  const ctx = await startNotebookTestHost();
  const letter = await ctx.writeLetter();
  const cited = await ctx.writeLetter();
  const other = await ctx.writeLetter();
  const open = await ctx.asAssistant('notebook.write', { title: 'Doubts', body: 'Too short.' });

  const hidden = await ctx.asAssistant('notebook.write', {
    title: 'More doubts',
    body: 'Too late.',
    isPrivate: true,
  });

  const fromOpen = { fromNoteID: open.noteID } as const;
  const fromHidden = { fromNoteID: hidden.noteID } as const;

  await ctx.asAssistant('notebook.link', { ...fromOpen, to: letter, type: 'disputes' });
  await ctx.asAssistant('notebook.link', { ...fromHidden, to: letter, type: 'disputes' });
  await ctx.asAssistant('notebook.link', { ...fromHidden, to: letter, type: 'supersedes' });
  await ctx.asAssistant('notebook.link', { ...fromOpen, to: cited, type: 'cites' });

  const counts = await ctx.countLinksTo([letter.id, cited.id, other.id], 'letters.letter');

  expect([...counts]).toStrictEqual([[letter.id, { disputes: 2, supersedes: 1 }]]);
});
