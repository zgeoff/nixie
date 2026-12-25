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
    await ctx.asAssistant('notebook.link', { ...link, item, type: 'cites' });
  }

  await ctx.asAssistant('notebook.link', { ...link, type: 'disputes' });
  await ctx.asAssistant('notebook.link', { ...link, type: 'supersedes' });

  const linking = await ctx.readLinksTo('assistant', [letter.id, other.id], 'letters.letter');

  expect(
    Array.from(linking, ([id, found]) => ({ ...found, id, notes: found.notes.length })),
  ).toStrictEqual([{ id: letter.id, notes: 25, total: 26, disputes: 1, supersedes: 1 }]);
});
