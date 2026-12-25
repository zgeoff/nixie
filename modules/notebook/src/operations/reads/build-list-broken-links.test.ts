import { expect, test } from 'bun:test';
import { startNotebookTestHost } from '../../test-utils/start-notebook-test-host.ts';

test('it lists 50 links to what is forgotten, the oldest edited note first, and counts them all', async () => {
  const ctx = await startNotebookTestHost();
  const letter = await ctx.writeLetter();
  const kept = await ctx.writeLetter();
  const old = await ctx.asAssistant('notebook.write', { title: 'Old', body: 'x' });

  ctx.clock.advance(1000);

  const jobs = await ctx.asAssistant('notebook.write', {
    title: 'Jobs',
    checklist: Array.from({ length: 51 }, (_, index) => ({ text: String(index) })),
  });

  for (let item = 1; item <= 51; item += 1) {
    await ctx.asAssistant('notebook.link', {
      fromNoteID: jobs.noteID,
      item,
      to: letter,
      type: 'cites',
    });
  }

  await ctx.asAssistant('notebook.link', { fromNoteID: old.noteID, to: letter, type: 'cites' });
  await ctx.asAssistant('notebook.link', { fromNoteID: old.noteID, to: kept, type: 'cites' });
  await ctx.asAssistant('notebook.retire', { noteID: old.noteID });
  await ctx.forgetLetter(letter);

  const broken = await ctx.asOwner('notebook.list-broken-links', {});

  expect({
    first: broken.links[0],
    second: broken.links[1]?.item,
    shown: broken.links.length,
    total: broken.total,
  }).toStrictEqual({
    first: {
      fromNoteID: old.noteID,
      title: 'Old',
      editedAtMs: ctx.clock.now() - 1000,
      isPrivate: false,
      item: null,
      to: { type: 'letters.letter', id: letter.id },
      type: 'cites',
      reason: null,
    },
    second: 1,
    shown: 50,
    total: 52,
  });
});
