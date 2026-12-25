import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { startEntryHost } from '../test-utils/start-entry-host.ts';

async function setupTest() {
  const host = await startEntryHost();

  return {
    ...host,
    addGroup: async (name: string) => {
      const added = await host.you.act('vault.add-group', { name });

      invariant(added.kind === 'done', added.kind);

      return added.value.groupID;
    },
  };
}

test('it removes an empty group', async () => {
  const ctx = await setupTest();
  const groupID = await ctx.addGroup('shops');
  const removed = await ctx.you.act('vault.remove-group', { groupID });
  const read = await ctx.readEntries();

  expect({ removed, groups: read.groups }).toMatchObject({ removed: { kind: 'done' }, groups: [] });
});

test('it keeps a group that holds an entry', async () => {
  const ctx = await setupTest();
  const groupID = await ctx.addGroup('shops');

  await ctx.addPassword({ groupID });

  const removed = await ctx.you.act('vault.remove-group', { groupID });

  expect(removed).toMatchObject({ kind: 'refused', refusal: { kind: 'group-holds-entries' } });
});

test('it keeps a group that holds an entry you forgot', async () => {
  const ctx = await setupTest();
  const groupID = await ctx.addGroup('shops');
  const entryID = await ctx.addPassword({ groupID });

  await ctx.you.act('vault.forget', { entryID });

  const removed = await ctx.you.act('vault.remove-group', { groupID });

  expect(removed).toMatchObject({ kind: 'refused', refusal: { kind: 'group-holds-entries' } });
});

test('it keeps the default group', async () => {
  const ctx = await setupTest();
  const groupID = await ctx.addGroup('shops');

  await ctx.you.act('vault.set-default-group', { groupID });

  const removed = await ctx.you.act('vault.remove-group', { groupID });

  expect(removed).toMatchObject({ kind: 'refused', refusal: { kind: 'default-group' } });
});
