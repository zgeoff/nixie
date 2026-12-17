import { expect, test } from 'bun:test';
import { startNotebookTestHost } from '../../test-utils/start-notebook-test-host.ts';

function setupTest() {
  return startNotebookTestHost({ startMs: Date.parse('2031-05-02T08:00:00.000Z') });
}

test('it names the note of a retire the owner reads', async () => {
  const ctx = await setupTest();

  const written = await ctx.asOwner('notebook.write', {
    title: 'Bike service',
    body: 'Book the chain swap.',
    tags: [],
    isPrivate: false,
  });

  await ctx.asOwner('notebook.edit', { noteID: written.noteID, body: 'Book the chain swap soon.' });

  const card = await ctx.describeRetire({ noteID: written.noteID });

  expect(card).toStrictEqual({
    sentence: 'Retire the note “Bike service”',
    fields: [],
    approveLabel: 'Retire note',
    basis: 'active at version 2',
  });
});
