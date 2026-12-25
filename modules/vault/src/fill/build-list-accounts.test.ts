import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { startEntryHost } from '../test-utils/start-entry-host.ts';

function setupTest() {
  return startEntryHost();
}

test('it lists each account with its sites and username, and leaves out a card and a forgotten entry', async () => {
  const ctx = await setupTest();
  const entryID = await ctx.addPassword();
  const goneID = await ctx.addPassword({ label: 'Moss forum' });

  await ctx.addCard();
  await ctx.you.act('vault.forget', { entryID: goneID });

  const listed = await ctx.you.act('vault.list', {});

  invariant(listed.kind === 'done', listed.kind);

  expect(listed.value).toStrictEqual({
    accounts: [
      {
        entryID,
        label: 'Tide shop',
        group: { groupID: expect.any(String), name: 'default' },
        sites: ['https://tide.example'],
        username: 'marlow@post.example',
        isLocked: false,
        isPending: false,
      },
    ],
  });
});

test('it lists only the accounts of the group that it is given', async () => {
  const ctx = await setupTest();
  const added = await ctx.you.act('vault.add-group', { name: 'shops' });

  invariant(added.kind === 'done', added.kind);

  const groupID = added.value.groupID;

  const entryID = await ctx.addPassword({ groupID });

  await ctx.addPassword({ label: 'Moss forum' });

  const listed = await ctx.you.act('vault.list', { groupID });

  expect(listed).toMatchObject({ kind: 'done', value: { accounts: [{ entryID }] } });
});

test('it says that nixie can’t tell the length of the password of a locked account', async () => {
  const ctx = await setupTest();
  const entryID = await ctx.addPassword();

  await ctx.lockEntry(entryID);

  const listed = await ctx.you.act('vault.list', {});

  expect(listed).toMatchObject({
    kind: 'done',
    value: {
      accounts: [{ isLocked: true, warning: expect.stringContaining('can’t tell its length') }],
    },
  });
});
