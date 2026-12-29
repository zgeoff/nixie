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

test('it adds the destination of the password form when the page is already bound', async () => {
  const ctx = await setupTest();
  const entryID = await ctx.addPassword();

  ctx.pages.show({
    viewID: 'vue_1',
    fields: [buildPageField({ control: 'E2', role: 'password' })],
    submits: [
      { control: 'E9', depth: 0, form: 0, point: null, postsTo: 'https://login.reef.example' },
    ],
  });

  const added = await ctx.you.act('vault.add-site', { viewID: 'vue_1', entryID });

  expect(added).toMatchObject({
    kind: 'done',
    value: { sites: ['https://tide.example', 'https://login.reef.example'] },
  });
});

test.each([
  { step: 'the username step', role: 'username', depth: 0 },
  { step: 'a password form in a same-origin frame', role: 'password', depth: 1 },
])('it approves the destination of $step', async (row) => {
  const ctx = await setupTest();
  const entryID = await ctx.addPassword();

  ctx.pages.show({
    viewID: 'vue_1',
    fields: [buildPageField({ control: 'E2', role: row.role, depth: row.depth })],
    submits: [
      {
        control: 'E9',
        depth: row.depth,
        form: 0,
        point: null,
        postsTo: 'https://login.reef.example',
      },
    ],
  });

  ctx.asks.add('vault.add-site');

  await ctx.you.act('vault.add-site', { viewID: 'vue_1', entryID, submit: 'E9' });

  const card = await ctx.readApproval();
  const result = await ctx.you.act('kernel.answer', card);
  const entry = await ctx.readEntry(entryID);

  expect({ result, sites: entry?.sites }).toMatchObject({
    result: { kind: 'done' },
    sites: ['https://tide.example', 'https://login.reef.example'],
  });
});

test('it lists the submit controls when their password destinations differ', async () => {
  const ctx = await setupTest();
  const entryID = await ctx.addPassword();

  ctx.pages.show({
    viewID: 'vue_1',
    fields: [buildPageField({ control: 'E2', role: 'password' })],
    submits: [
      { control: 'E9', depth: 0, form: 0, point: null, postsTo: 'https://login.reef.example' },
      { control: 'E10', depth: 0, form: 0, point: null, postsTo: 'https://login.quay.example' },
    ],
  });

  const added = await ctx.you.act('vault.add-site', { viewID: 'vue_1', entryID });

  expect(added).toMatchObject({
    kind: 'refused',
    refusal: {
      kind: 'wrong-site',
      message: expect.stringContaining(
        'E9 → https://login.reef.example, E10 → https://login.quay.example',
      ),
    },
  });
});

test('it adds only the destination approved on the selected submit control’s card', async () => {
  const ctx = await setupTest();
  const entryID = await ctx.addPassword();

  ctx.pages.show({
    viewID: 'vue_1',
    fields: [buildPageField({ control: 'E2', role: 'password' })],
    submits: [
      { control: 'E9', depth: 0, form: 0, point: null, postsTo: 'https://login.reef.example' },
      { control: 'E10', depth: 0, form: 0, point: null, postsTo: 'https://login.quay.example' },
    ],
  });

  ctx.asks.add('vault.add-site');

  await ctx.you.act('vault.add-site', { viewID: 'vue_1', entryID, submit: 'E10' });

  const card = await ctx.readApproval();
  const listed = await ctx.you.act('kernel.questions', { state: 'open' });
  const approved = await ctx.you.act('kernel.answer', card);
  const entry = await ctx.readEntry(entryID);

  expect({ approved, listed, sites: entry?.sites }).toMatchObject({
    approved: { kind: 'done' },
    listed: {
      kind: 'done',
      value: [
        {
          description: {
            kind: 'drawn',
            value: {
              fields: expect.arrayContaining([
                { label: 'New site', value: 'https://login.quay.example' },
              ]),
            },
          },
        },
      ],
    },
    sites: ['https://tide.example', 'https://login.quay.example'],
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
