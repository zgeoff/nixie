import { expect, test } from 'bun:test';
import { startEntryHost } from '../test-utils/start-entry-host.ts';

function setupTest() {
  return startEntryHost();
}

test('it opens the entry again with the key that a tap brings', async () => {
  const ctx = await setupTest();
  const entryID = await ctx.addPassword();
  const client = await ctx.lockEntry(entryID);

  await ctx.actWithTap(client, 'fern', 'vault.unlock', { entryID });

  const entry = await ctx.readEntry(entryID);
  const revealed = await ctx.reveal(entryID);

  expect({ entry, revealed }).toMatchObject({
    entry: { isLocked: false, warning: null },
    revealed: { kind: 'done', value: { value: 'low-tide-at-dawn' } },
  });
});

test('it refuses an entry that is not locked', async () => {
  const ctx = await setupTest();
  const entryID = await ctx.addPassword();
  const unlocked = await ctx.you.act('vault.unlock', { entryID });

  expect(unlocked).toMatchObject({ kind: 'refused', refusal: { kind: 'not-locked' } });
});
