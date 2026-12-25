import { expect, test } from 'bun:test';
import { buildPageField } from '../test-utils/build-page-field.ts';
import { startEntryHost } from '../test-utils/start-entry-host.ts';

function setupTest() {
  return startEntryHost();
}

test('it adds the site of the page, where a sign-in then works', async () => {
  const ctx = await setupTest();
  const entryID = await ctx.addPassword();

  ctx.pages.show({
    viewID: 'vue_1',
    origin: 'https://login.tide.example',
    fields: [
      buildPageField({
        control: 'E2',
        role: 'password',
        origin: 'https://login.tide.example',
        postsTo: 'https://login.tide.example',
      }),
    ],
  });

  const added = await ctx.you.act('vault.add-site', { viewID: 'vue_1', entryID });
  const signedIn = await ctx.you.act('vault.sign-in', { viewID: 'vue_1', entryID, submit: 'E9' });

  expect({ added, signedIn }).toMatchObject({
    added: {
      kind: 'done',
      value: { sites: ['https://tide.example', 'https://login.tide.example'] },
    },
    signedIn: { kind: 'done', value: { status: 'signed-in' } },
  });
});

test('it adds a site to a locked account, which stays locked', async () => {
  const ctx = await setupTest();
  const entryID = await ctx.addPassword();

  await ctx.lockEntry(entryID);

  ctx.pages.show({ viewID: 'vue_1', origin: 'https://login.tide.example', fields: [] });

  const added = await ctx.you.act('vault.add-site', { viewID: 'vue_1', entryID });
  const entry = await ctx.readEntry(entryID);

  expect({ added, entry }).toMatchObject({
    added: { kind: 'done' },
    entry: { isLocked: true, sites: ['https://tide.example', 'https://login.tide.example'] },
  });
});

test('it refuses a site that the account has already', async () => {
  const ctx = await setupTest();
  const entryID = await ctx.addPassword();

  ctx.pages.show({ viewID: 'vue_1', fields: [] });

  const added = await ctx.you.act('vault.add-site', { viewID: 'vue_1', entryID });

  expect(added).toMatchObject({ kind: 'refused', refusal: { kind: 'site-known' } });
});

test('it refuses a page that is not over https', async () => {
  const ctx = await setupTest();
  const entryID = await ctx.addPassword();

  ctx.pages.show({ viewID: 'vue_1', origin: 'http://tide.example', fields: [] });

  const added = await ctx.you.act('vault.add-site', { viewID: 'vue_1', entryID });

  expect(added).toMatchObject({ kind: 'refused', refusal: { kind: 'wrong-site' } });
});

test('it adds no site from a card whose page went before you answered', async () => {
  const ctx = await setupTest();
  const entryID = await ctx.addPassword();

  ctx.pages.show({ viewID: 'vue_1', origin: 'https://login.tide.example', fields: [] });
  ctx.asks.add('vault.add-site');

  await ctx.you.act('vault.add-site', { viewID: 'vue_1', entryID });

  const card = await ctx.readApproval();

  ctx.pages.close('vue_1');

  await ctx.you.act('kernel.answer', card);

  const entry = await ctx.readEntry(entryID);

  expect(entry?.sites).toStrictEqual(['https://tide.example']);
});
