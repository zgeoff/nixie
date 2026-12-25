import { expect, test } from 'bun:test';
import { readDoneValue } from '../../test-utils/read-done.ts';
import { startMemoryHost } from '../../test-utils/start-memory-host.ts';

test('it gives you the text of an item, a retired one too, and gives anyone else nothing', async () => {
  const ctx = await startMemoryHost();

  const item = await readDoneValue(
    ctx.owner.act('memory.remember', { text: 'Waters the ferns first', subject: 'owner' }),
  );

  await ctx.owner.act('memory.retire', { itemID: item.itemID, version: 1 });

  const yours = await ctx.describeItem('owner', item.itemID);
  const theirs = await ctx.describeItem('assistant', item.itemID);

  expect({ yours, theirs }).toStrictEqual({ yours: 'Waters the ferns first', theirs: null });
});

test('it gives nothing for an item that was forgotten or no longer opens', async () => {
  const ctx = await startMemoryHost();

  const forgotten = await readDoneValue(
    ctx.owner.act('memory.remember', { text: 'Waters the ferns first', subject: 'owner' }),
  );

  const damaged = await readDoneValue(
    ctx.owner.act('memory.remember', { text: 'The roses need shade', subject: 'owner' }),
  );

  await ctx.owner.act('memory.forget', { itemID: forgotten.itemID, version: 1 });
  await ctx.damage(damaged.itemID);

  const words = [
    await ctx.describeItem('owner', forgotten.itemID),
    await ctx.describeItem('owner', damaged.itemID),
  ];

  expect(words).toStrictEqual([null, null]);
});
