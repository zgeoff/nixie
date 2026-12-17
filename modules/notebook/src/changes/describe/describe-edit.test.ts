import { expect, test } from 'bun:test';
import { startNotebookTestHost } from '../../test-utils/start-notebook-test-host.ts';

function setupTest() {
  return startNotebookTestHost({ startMs: Date.parse('2031-05-02T08:00:00.000Z') });
}

test('it shows the new title and text of an edit to a note the owner reads', async () => {
  const ctx = await setupTest();

  const written = await ctx.asOwner('notebook.write', {
    title: 'Bike service',
    body: 'Book the chain swap.',
    tags: [],
    isPrivate: false,
  });

  await ctx.asOwner('notebook.edit', { noteID: written.noteID, body: 'Book the chain swap soon.' });

  const card = await ctx.describeEdit({ noteID: written.noteID, title: 'Bike', body: 'Done' });

  expect(card).toStrictEqual({
    sentence: 'Change the note “Bike service”',
    fields: [
      { label: 'New title', value: 'Bike' },
      { label: 'New text', value: 'Done' },
    ],
    approveLabel: 'Change note',
    basis: 'active at version 2',
  });
});

test('it shows none of the new words of an edit that makes a note private', async () => {
  const ctx = await setupTest();

  const written = await ctx.asOwner('notebook.write', {
    title: 'Bike service',
    body: 'Book the chain swap.',
    tags: [],
    isPrivate: false,
  });

  await ctx.asOwner('notebook.edit', { noteID: written.noteID, body: 'Book the chain swap soon.' });

  const card = await ctx.describeEdit({
    noteID: written.noteID,
    body: 'Secret words',
    isPrivate: true,
  });

  expect(card).toStrictEqual({
    sentence: 'Change the note “Bike service” and make it private',
    fields: [],
    approveLabel: 'Change note',
    basis: 'active at version 2',
  });
});

test('it names no private note on the card of an edit to it', async () => {
  const ctx = await setupTest();

  const hidden = await ctx.asAssistant('notebook.write', {
    title: 'Surprise party',
    body: 'Friday.',
    tags: [],
    isPrivate: true,
  });

  const card = await ctx.describeEdit({ noteID: hidden.noteID, body: 'Saturday.' });

  expect(card).toStrictEqual({
    sentence: "Change a note you can't read: it is private, or gone",
    fields: [],
    approveLabel: 'Change note',
  });
});
