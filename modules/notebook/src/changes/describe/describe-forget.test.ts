import { expect, test } from 'bun:test';
import { startNotebookTestHost } from '../../test-utils/start-notebook-test-host.ts';

function setupTest() {
  return startNotebookTestHost({ startMs: Date.parse('2031-05-02T08:00:00.000Z') });
}

test('it names the note and the version read on the card of a forget', async () => {
  const ctx = await setupTest();

  const written = await ctx.asOwner('notebook.write', {
    title: 'Bike service',
    body: 'Book the chain swap.',
    tags: [],
    isPrivate: false,
  });

  await ctx.asOwner('notebook.edit', { noteID: written.noteID, body: 'Book the chain swap soon.' });

  const card = await ctx.describeForget({ noteID: written.noteID, version: 2 });

  expect(card).toStrictEqual({
    sentence: 'Forget the note “Bike service” and every version of it',
    fields: [{ label: 'Read at version', value: '2' }],
    approveLabel: 'Forget note',
    basis: 'active at version 2',
  });
});

test('it warns that a held forget changes nothing once the note moved past the version read', async () => {
  const ctx = await setupTest();

  const written = await ctx.asOwner('notebook.write', {
    title: 'Bike service',
    body: 'Book the chain swap.',
    tags: [],
    isPrivate: false,
  });

  await ctx.asOwner('notebook.edit', { noteID: written.noteID, body: 'Book the chain swap soon.' });

  const card = await ctx.describeForget({ noteID: written.noteID, version: 1 });

  expect(card).toStrictEqual({
    sentence:
      'Forget the note “Bike service”, which changed after it was read; approving changes nothing',
    fields: [
      { label: 'Read at version', value: '1' },
      { label: 'Now at version', value: '2' },
    ],
    approveLabel: 'Forget note',
    basis: 'active at version 2',
    approvingChangesNothing: true,
  });
});

test('it names no note on the card of a forget of a note the owner cannot read', async () => {
  const ctx = await setupTest();

  const hidden = await ctx.asAssistant('notebook.write', {
    title: 'Surprise party',
    body: 'Friday.',
    tags: [],
    isPrivate: true,
  });

  const card = await ctx.describeForget({ noteID: hidden.noteID, version: 1 });

  expect(card).toStrictEqual({
    sentence: "Forget a note you can't read: it is private, or gone",
    fields: [],
    approveLabel: 'Forget note',
  });
});
