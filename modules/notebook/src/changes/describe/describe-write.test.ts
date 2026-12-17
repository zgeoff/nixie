import { expect, test } from 'bun:test';
import { startNotebookTestHost } from '../../test-utils/start-notebook-test-host.ts';

function setupTest() {
  return startNotebookTestHost({ startMs: Date.parse('2031-05-02T08:00:00.000Z') });
}

test('it shows the title, text and tags of a note to write', async () => {
  const ctx = await setupTest();

  const card = await ctx.describeWrite({
    title: 'Seed order',
    body: 'Broad beans.',
    tags: ['garden', 'spring'],
  });

  expect(card).toStrictEqual({
    sentence: 'Write a note',
    fields: [
      { label: 'Title', value: 'Seed order' },
      { label: 'Text', value: 'Broad beans.' },
      { label: 'Tags', value: 'garden, spring' },
    ],
    approveLabel: 'Write note',
  });
});

test('it shows none of the words of a private note to write', async () => {
  const ctx = await setupTest();
  const card = await ctx.describeWrite({ title: 'Gift', body: 'A kite.', isPrivate: true });

  expect(card).toStrictEqual({
    sentence: 'Write a private note',
    fields: [],
    approveLabel: 'Write note',
  });
});
