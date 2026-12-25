import { expect, test } from 'bun:test';
import { startEntryHost } from '../test-utils/start-entry-host.ts';

function setupTest() {
  return startEntryHost();
}

test('it refuses a name that a group has already', async () => {
  const ctx = await setupTest();

  await ctx.you.act('vault.add-group', { name: 'shops' });

  const again = await ctx.you.act('vault.add-group', { name: 'shops' });

  expect(again).toMatchObject({ kind: 'refused', refusal: { kind: 'group-exists' } });
});

test.each(['Shops', 'my shops', '', 'a'.repeat(33)])(
  'it takes no group named "%s"',
  async (name) => {
    const ctx = await setupTest();
    const added = await ctx.you.act('vault.add-group', { name });

    expect(added.kind).toBe('invalid');
  },
);
