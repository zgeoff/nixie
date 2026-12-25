import { expect, test } from 'bun:test';
import { readDoneValue } from '../../test-utils/read-done.ts';
import { startMemoryHost } from '../../test-utils/start-memory-host.ts';

test('it shows a gist of 80 emoji whole', async () => {
  const ctx = await startMemoryHost();
  const letter = await ctx.writeLetter();

  const gist = '🌧'.repeat(80);

  await readDoneValue(
    ctx.owner.act('memory.remember', {
      text: 'It rains',
      gist,
      topic: 'Places',
      subject: 'owner',
      sourceIDs: [letter],
    }),
  );

  const citing = await readDoneValue(ctx.owner.act('memory.list-citing', { subject: letter }));

  expect(citing.items).toMatchObject([{ gist }]);
});

test('it lists the items that cite a record, and none that was forgotten', async () => {
  const ctx = await startMemoryHost();
  const letter = await ctx.writeLetter();

  const cited = await readDoneValue(
    ctx.owner.act('memory.remember', {
      text: 'The pool shuts in May',
      gist: 'pool season',
      topic: 'Places',
      subject: 'owner',
      sourceIDs: [letter],
    }),
  );

  const gone = await readDoneValue(
    ctx.owner.act('memory.remember', {
      ...ctx.labels,
      text: 'Gone',
      subject: 'owner',
      sourceIDs: [letter],
    }),
  );

  await ctx.owner.act('memory.remember', { ...ctx.labels, text: 'Another', subject: 'owner' });

  await ctx.owner.act('memory.forget', {
    items: [{ itemID: gone.itemID, version: 1, state: 'active' }],
  });

  const citing = await readDoneValue(ctx.owner.act('memory.list-citing', { subject: letter }));

  expect(citing).toStrictEqual({
    items: [{ itemID: cited.itemID, shortID: cited.shortID, gist: 'pool season' }],
    count: 1,
  });
});
