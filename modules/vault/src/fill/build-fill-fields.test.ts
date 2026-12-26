import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { buildPageField } from '../test-utils/build-page-field.ts';
import { startEntryHost } from '../test-utils/start-entry-host.ts';

async function setupTest() {
  const host = await startEntryHost();

  host.pages.show({
    viewID: 'vue_1',
    fields: [
      buildPageField({ control: 'E1', role: 'username' }),
      buildPageField({ control: 'E2', role: 'password' }),
      buildPageField({ control: 'E3', role: 'new-password' }),
    ],
  });

  host.pages.show({ viewID: 'vue_2', origin: 'https://login.tide.example', fields: [] });

  return {
    ...host,
    addGroup: async (name: string) => {
      const added = await host.you.act('vault.add-group', { name });

      invariant(added.kind === 'done', added.kind);

      return added.value.groupID;
    },

    // Has the operation ask, and gives what its card says.
    readCard: async (operation: string, input: object) => {
      host.asks.add(operation);

      await host.you.actByName(operation, input, { waitForOutcomeMs: 0 });

      const listed = await host.you.act('kernel.questions', { state: 'open' });

      invariant(listed.kind === 'done', listed.kind);

      const description = listed.value.at(-1)?.description;

      invariant(description?.kind === 'drawn', 'the card is drawn');

      return description.value;
    },
  };
}

test.each([
  ['vault.sign-in', 'Sign in'],
  ['vault.change-password', 'Change the password'],
])(
  'it shows the group of the account on the card of %s, whose button says %s',
  async (operation, approveLabel) => {
    const ctx = await setupTest();
    const groupID = await ctx.addGroup('shops');
    const entryID = await ctx.addPassword({ groupID });
    const card = await ctx.readCard(operation, { viewID: 'vue_1', entryID, submit: 'E9' });

    expect(card).toMatchObject({
      approveLabel,
      fields: [
        { label: 'Entry', value: 'Tide shop' },
        { label: 'Username', value: 'marlow@post.example' },
        { label: 'Group', value: 'shops' },
        { label: 'Site', value: 'https://tide.example' },
      ],
    });
  },
);

test('it shows the group of the account that a site is added to, and says so on the button', async () => {
  const ctx = await setupTest();
  const groupID = await ctx.addGroup('shops');
  const entryID = await ctx.addPassword({ groupID });
  const card = await ctx.readCard('vault.add-site', { viewID: 'vue_2', entryID });

  expect(card).toMatchObject({
    approveLabel: 'Add the site',
    fields: [
      { label: 'Entry', value: 'Tide shop' },
      { label: 'Username', value: 'marlow@post.example' },
      { label: 'Group', value: 'shops' },
      { label: 'New site', value: 'https://login.tide.example' },
      { label: 'Its sites now', value: 'https://tide.example' },
    ],
  });
});

test('it shows the group that a sign-up names, and says so on the button', async () => {
  const ctx = await setupTest();
  const groupID = await ctx.addGroup('shops');

  const card = await ctx.readCard('vault.sign-up', {
    viewID: 'vue_1',
    submit: 'E9',
    label: 'Tide shop',
    username: 'moss',
    groupID,
  });

  expect(card).toMatchObject({
    approveLabel: 'Sign up',
    fields: [
      { label: 'Entry', value: 'Tide shop' },
      { label: 'Username', value: 'moss' },
      { label: 'Group', value: 'shops' },
      { label: 'Site', value: 'https://tide.example' },
    ],
  });
});

test('it shows the group named default for a sign-up in a vault that has no group yet', async () => {
  const ctx = await setupTest();

  const card = await ctx.readCard('vault.sign-up', {
    viewID: 'vue_1',
    submit: 'E9',
    label: 'Tide shop',
    username: 'moss',
  });

  expect(card.fields).toContainEqual({ label: 'Group', value: 'default' });
});
