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

test('it makes a group that you named default the one of an entry that names none', async () => {
  const ctx = await setupTest();

  await ctx.you.act('vault.add-group', { name: 'default' });
  await ctx.addPassword();

  const read = await ctx.readEntries();

  expect({
    groups: read.groups.map((group) => ({ name: group.name, isDefault: group.isDefault })),
    isInIt: read.entries[0]?.groupID === read.groups[0]?.groupID,
  }).toStrictEqual({ groups: [{ name: 'default', isDefault: true }], isInIt: true });
});

test.each(['Shops', 'my shops', '', 'a'.repeat(33)])(
  'it takes no group named "%s"',
  async (name) => {
    const ctx = await setupTest();
    const added = await ctx.you.act('vault.add-group', { name });

    expect(added.kind).toBe('invalid');
  },
);
