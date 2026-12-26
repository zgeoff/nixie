import { expect, test } from 'bun:test';
import { startMomentHost } from '../test-utils/start-moment-host.ts';

test('it finds the items that a moment can link to, each with its words', async () => {
  const ctx = await startMomentHost();
  const found = await ctx.you('moments.find-items', { query: '  shade ' });

  expect(found).toMatchObject({
    kind: 'done',
    value: {
      items: [
        { subject: { type: 'garden.plant', id: 'fern' }, words: 'A shady fern, found by shade' },
      ],
    },
  });
});

test('it refuses a search with no word', async () => {
  const ctx = await startMomentHost();
  const found = await ctx.you('moments.find-items', { query: ' ' });

  expect(found).toMatchObject({ kind: 'invalid' });
});
