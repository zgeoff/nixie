import { expect, test } from 'bun:test';
import { readDoneValue } from '../../test-utils/read-done.ts';
import { startMemoryHost } from '../../test-utils/start-memory-host.ts';

test('it reads an item as it was at a version, and gives no words once it is forgotten', async () => {
  const ctx = await startMemoryHost();

  const written = await readDoneValue(
    ctx.owner.act('memory.remember', { ...ctx.labels, text: 'Opens at ten', subject: 'owner' }),
  );

  const edited = await readDoneValue(
    ctx.owner.act('memory.edit', { itemID: written.itemID, version: 1, text: 'Opens at nine' }),
  );

  const versions = [{ itemID: written.itemID, version: 1 }];

  const before = await readDoneValue(ctx.owner.act('memory.read-versions', { versions }));

  await ctx.owner.act('memory.forget', {
    items: [{ itemID: written.itemID, version: edited.version, state: 'active' }],
  });

  const after = await readDoneValue(ctx.owner.act('memory.read-versions', { versions }));

  const base = { itemID: written.itemID, shortID: written.shortID, version: 1 };

  expect([before.versions, after.versions]).toStrictEqual([
    [{ ...base, text: 'Opens at ten' }],
    [{ ...base, text: null }],
  ]);
});
