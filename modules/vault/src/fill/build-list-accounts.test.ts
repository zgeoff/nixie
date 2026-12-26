import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { buildPageField } from '../test-utils/build-page-field.ts';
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
    groups: [{ groupID: expect.any(String), name: 'default' }],
  });
});

test('it gives the ID of an empty group, which a sign-up then takes', async () => {
  const ctx = await setupTest();

  await ctx.you.act('vault.add-group', { name: 'marina' });

  ctx.pages.show({
    viewID: 'vue_1',
    fields: [
      buildPageField({ control: 'E1', role: 'username' }),
      buildPageField({ control: 'E2', role: 'new-password' }),
    ],
  });

  const listed = await ctx.you.act('vault.list', {});

  invariant(listed.kind === 'done', listed.kind);

  const group = listed.value.groups.find((one) => one.name === 'marina');

  invariant(group !== undefined, 'the empty group is listed');

  const signedUp = await ctx.you.actByName('vault.sign-up', {
    viewID: 'vue_1',
    submit: 'E9',
    label: 'Tide shop',
    username: 'moss',
    groupID: group.groupID,
  });

  const after = await ctx.you.actByName('vault.list', { groupID: group.groupID });

  expect({ signedUp, after }).toMatchObject({
    signedUp: { kind: 'done' },
    after: { kind: 'done', value: { accounts: [{ label: 'Tide shop', group }] } },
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
