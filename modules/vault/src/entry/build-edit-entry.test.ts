import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { startEntryHost } from '../test-utils/start-entry-host.ts';

async function setupTest() {
  const host = await startEntryHost({ vault: { isWider: () => Promise.resolve(true) } });

  return {
    ...host,
    addGroup: async (name: string) => {
      const added = await host.you.act('vault.add-group', { name });

      invariant(added.kind === 'done', added.kind);

      return added.value.groupID;
    },
  };
}

test('it gives the entry a new password, and the old one is gone', async () => {
  const ctx = await setupTest();
  const entryID = await ctx.addPassword();

  await ctx.you.act('vault.edit', { entryID, password: 'high-tide-at-noon' });

  const revealed = await ctx.reveal(entryID);
  const everything = await ctx.readEverything();

  expect({ revealed, isOldKept: everything.includes('low-tide-at-dawn') }).toMatchObject({
    revealed: { kind: 'done', value: { value: 'high-tide-at-noon' } },
    isOldKept: false,
  });
});

test('it moves an entry to another group, and tells the rules when that one allows more', async () => {
  const ctx = await setupTest();
  const entryID = await ctx.addPassword();
  const groupID = await ctx.addGroup('shops');

  await ctx.you.act('vault.edit', { entryID, groupID });

  const entry = await ctx.readEntry(entryID);

  const heard = ctx.ruled.find((ruled) => ruled.operation === 'vault.edit');

  expect({ groupID: entry?.groupID, heard: heard?.effects }).toStrictEqual({
    groupID,
    heard: ['vault.edit', 'vault.widen-group'],
  });
});

test('it replaces a locked password under the same lock with the key that a tap brings', async () => {
  const ctx = await setupTest();
  const entryID = await ctx.addPassword();
  const client = await ctx.lockEntry(entryID);

  const edited = await ctx.actWithTap(client, 'fern', 'vault.edit', {
    entryID,
    password: 'high-tide-at-noon',
  });

  const entry = await ctx.readEntry(entryID);
  const revealed = await ctx.actWithTap(client, 'fern', 'secrets.reveal', { ref: entry?.refs[0] });

  expect({ edited, entry, revealed }).toMatchObject({
    edited: { result: { kind: 'done' } },
    entry: { isLocked: true },
    revealed: { result: { kind: 'done', value: { value: 'high-tide-at-noon' } } },
  });
});

test('it moves a locked entry with no tap', async () => {
  const ctx = await setupTest();
  const entryID = await ctx.addPassword();
  const groupID = await ctx.addGroup('shops');

  await ctx.lockEntry(entryID);

  const edited = await ctx.you.act('vault.edit', { entryID, groupID });
  const entry = await ctx.readEntry(entryID);

  expect({ edited, entry }).toMatchObject({
    edited: { kind: 'done' },
    entry: { groupID, isLocked: true },
  });
});

test('it refuses a password for a card', async () => {
  const ctx = await setupTest();
  const entryID = await ctx.addCard();
  const edited = await ctx.you.act('vault.edit', { entryID, password: 'high-tide-at-noon' });

  expect(edited).toMatchObject({ kind: 'refused', refusal: { kind: 'wrong-kind' } });
});

test('it refuses an entry that you forgot', async () => {
  const ctx = await setupTest();
  const entryID = await ctx.addPassword();

  await ctx.you.act('vault.forget', { entryID });

  const edited = await ctx.you.act('vault.edit', { entryID, password: 'high-tide-at-noon' });

  expect(edited).toMatchObject({ kind: 'refused' });
});
