import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { startEntryHost } from '../test-utils/start-entry-host.ts';

function setupTest() {
  return startEntryHost();
}

test('it sends the next entry that names no group to the new default, and moves no other', async () => {
  const ctx = await setupTest();
  const firstID = await ctx.addPassword();
  const added = await ctx.you.act('vault.add-group', { name: 'shops' });

  invariant(added.kind === 'done', added.kind);

  const groupID = added.value.groupID;

  await ctx.you.act('vault.set-default-group', { groupID });

  const nextID = await ctx.addPassword({ label: 'Moss forum' });
  const read = await ctx.readEntries();

  const groupOf = new Map(read.entries.map((entry) => [entry.entryID, entry.groupID]));

  expect({
    first: groupOf.get(firstID) === groupID,
    next: groupOf.get(nextID) === groupID,
    defaults: read.groups.filter((group) => group.isDefault).map((group) => group.name),
  }).toStrictEqual({ first: false, next: true, defaults: ['shops'] });
});

test('it refuses a group that no one named', async () => {
  const ctx = await setupTest();
  const set = await ctx.you.actByName('vault.set-default-group', { groupID: 'grp-none' });

  expect(set).toMatchObject({ kind: 'refused' });
});
