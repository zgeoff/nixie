import { expect, test } from 'bun:test';
import { buildPageField } from '../test-utils/build-page-field.ts';
import { startEntryHost } from '../test-utils/start-entry-host.ts';

function setupTest() {
  return startEntryHost();
}

test('it types the username and the password, and says that the page moved on', async () => {
  const ctx = await setupTest();
  const entryID = await ctx.addPassword();

  ctx.pages.show({
    viewID: 'vue_1',
    fields: [
      buildPageField({ control: 'E1', role: 'username' }),
      buildPageField({ control: 'E2', role: 'password' }),
    ],
    text: 'Hello marlow',
  });

  const result = await ctx.you.act('vault.sign-in', { viewID: 'vue_1', entryID, submit: 'E9' });

  expect({ result, typed: ctx.browser.typed, pressed: ctx.browser.pressed }).toStrictEqual({
    result: {
      kind: 'done',
      actionID: expect.any(String),
      changed: '',
      sources: [{ type: 'vault.entry', id: entryID }],
      value: {
        status: 'signed-in',
        filled: ['username', 'password'],
        page: { address: 'https://tide.example/home', text: 'Hello marlow' },
      },
    },
    typed: [
      { control: 'E1', value: 'marlow@post.example' },
      { control: 'E2', value: 'low-tide-at-dawn' },
    ],
    pressed: ['E9'],
  });
});

test('it types only the username on a page that asks for it first, and answers next-step', async () => {
  const ctx = await setupTest();
  const entryID = await ctx.addPassword();

  ctx.pages.show({
    viewID: 'vue_1',
    fields: [buildPageField({ control: 'E1', role: 'username' })],
    landing: { hasPasswordField: true },
  });

  const result = await ctx.you.act('vault.sign-in', { viewID: 'vue_1', entryID, submit: 'E9' });

  expect({ result, typed: ctx.browser.typed }).toMatchObject({
    result: { kind: 'done', value: { status: 'next-step', filled: ['username'] } },
    typed: [{ control: 'E1', value: 'marlow@post.example' }],
  });
});

test('it sends nothing when a saved password form submits to a site a rule denies', async () => {
  const ctx = await setupTest();

  const entryID = await ctx.addPassword({
    sites: ['https://tide.example', 'https://login.reef.example'],
  });

  ctx.deniedHosts.add('login.reef.example');

  ctx.pages.show({
    viewID: 'vue_1',
    fields: [buildPageField({ control: 'E2', role: 'password' })],
    submits: [
      { control: 'E9', depth: 0, form: 0, point: null, postsTo: 'https://login.reef.example' },
    ],
  });

  const result = await ctx.you.act('vault.sign-in', { viewID: 'vue_1', entryID, submit: 'E9' });

  expect({
    result,
    typed: ctx.browser.typed,
    pressed: ctx.browser.pressed,
    sent: ctx.browser.sent,
  }).toMatchObject({ result: { kind: 'denied' }, typed: [], pressed: [], sent: [] });
});

test.each(['https://reef.example/welcome', 'blob:https://reef.example/order'])(
  'it names no address and no words of a denied site at %s',
  async (address) => {
    const ctx = await setupTest();
    const entryID = await ctx.addPassword();

    ctx.deniedHosts.add('reef.example');

    ctx.pages.show({
      viewID: 'vue_1',
      fields: [buildPageField({ control: 'E2', role: 'password' })],
      text: 'coral',
      landing: { address },
    });

    const result = await ctx.you.act('vault.sign-in', { viewID: 'vue_1', entryID, submit: 'E9' });

    expect(result).toMatchObject({
      kind: 'done',
      value: {
        status: 'signed-in',
        page: { address: 'a site that a rule denies', text: '' },
      },
    });
  },
);

test('it asks for another look after submitting only a username on a page that stayed', async () => {
  const ctx = await setupTest();
  const entryID = await ctx.addPassword();

  ctx.pages.show({
    viewID: 'vue_1',
    fields: [buildPageField({ control: 'E1', role: 'username' })],
    landing: { hasMoved: false, hasPasswordField: true },
  });

  const result = await ctx.you.act('vault.sign-in', { viewID: 'vue_1', entryID, submit: 'E9' });

  expect(result).toMatchObject({
    kind: 'done',
    value: { status: 'stayed', message: 'Only the username was sent. Read the page again.' },
  });
});

test('it says what to do and what became of each field when the page stayed', async () => {
  const ctx = await setupTest();
  const entryID = await ctx.addPassword();

  ctx.pages.show({
    viewID: 'vue_1',
    fields: [
      buildPageField({ control: 'E1', role: 'username' }),
      buildPageField({ control: 'E2', role: 'password' }),
      buildPageField({ control: 'E3', role: null, skipped: 'hidden' }),
    ],
    landing: { hasMoved: false, hasPasswordField: true, address: 'https://tide.example/login' },
  });

  const result = await ctx.you.act('vault.sign-in', { viewID: 'vue_1', entryID, submit: 'E9' });

  expect(result).toMatchObject({
    kind: 'done',
    value: {
      status: 'stayed',
      message:
        'The page stayed after the submit and still asks for a password, so nixie can’t tell whether the site took it. Read the page. If the site refused the password, ask marlow to fix the password in the vault, and do not guess another one.',
      fields: [
        { control: 'E1', role: 'username', isFilled: true, skipped: null },
        { control: 'E2', role: 'password', isFilled: true, skipped: null },
        { control: 'E3', role: null, isFilled: false, skipped: 'hidden' },
      ],
    },
  });
});

test('it says that it signed in when the page stayed and its password field went', async () => {
  const ctx = await setupTest();
  const entryID = await ctx.addPassword();

  ctx.pages.show({
    viewID: 'vue_1',
    fields: [buildPageField({ control: 'E2', role: 'password' })],
    landing: { hasMoved: false, hasPasswordField: false },
  });

  const result = await ctx.you.act('vault.sign-in', { viewID: 'vue_1', entryID, submit: 'E9' });

  expect({ result, kept: ctx.keptFiles }).toStrictEqual({
    result: {
      kind: 'done',
      actionID: expect.any(String),
      changed: '',
      sources: [{ type: 'vault.entry', id: entryID }],
      value: {
        status: 'signed-in',
        filled: ['password'],
        page: { address: 'https://tide.example/home', text: '' },
      },
    },
    kept: [],
  });
});

test('it keeps a page that stayed with the password cut out of it', async () => {
  const ctx = await setupTest();
  const entryID = await ctx.addPassword();

  ctx.pages.show({
    viewID: 'vue_1',
    fields: [buildPageField({ control: 'E2', role: 'password' })],
    text: 'Wrong password: {E2}',
    landing: { hasMoved: false },
  });

  await ctx.you.act('vault.sign-in', { viewID: 'vue_1', entryID, submit: 'E9' });

  expect(ctx.keptFiles).toStrictEqual([
    expect.stringMatching(/^<p>Wrong password: (?!.*low-tide-at-dawn).+<\/p>$/u),
  ]);
});

test('it answers with no password in the text of a page that repeats it', async () => {
  const ctx = await setupTest();
  const entryID = await ctx.addPassword();

  ctx.pages.show({
    viewID: 'vue_1',
    fields: [buildPageField({ control: 'E2', role: 'password' })],
    text: 'You typed {E2}',
  });

  const result = await ctx.you.act('vault.sign-in', { viewID: 'vue_1', entryID, submit: 'E9' });

  expect(JSON.stringify(result)).toMatch(/^(?!.*low-tide-at-dawn).*You typed /u);
});

test('it refuses an account that no entry holds, and types nothing', async () => {
  const ctx = await setupTest();

  await ctx.addPassword();

  ctx.pages.show({
    viewID: 'vue_1',
    fields: [buildPageField({ control: 'E2', role: 'password' })],
  });

  const result = await ctx.you.actByName('vault.sign-in', {
    viewID: 'vue_1',
    entryID: 'acc-none',
    submit: 'E9',
  });

  expect({ result, typed: ctx.browser.typed }).toMatchObject({
    result: { kind: 'refused', refusal: { kind: 'unknown-entry' } },
    typed: [],
  });
});

test('it refuses a page of another site than the ones of the account', async () => {
  const ctx = await setupTest();
  const entryID = await ctx.addPassword();

  ctx.pages.show({
    viewID: 'vue_1',
    origin: 'https://tide.test',
    fields: [
      buildPageField({
        control: 'E2',
        role: 'password',
        origin: 'https://tide.test',
        postsTo: null,
      }),
    ],
  });

  const result = await ctx.you.act('vault.sign-in', { viewID: 'vue_1', entryID, submit: 'E9' });

  expect({ result, typed: ctx.browser.typed }).toMatchObject({
    result: {
      kind: 'refused',
      refusal: {
        kind: 'wrong-site',
        message: expect.stringContaining('The page is on https://tide.test, which is no site of'),
      },
    },
    typed: [],
  });
});

test('it refuses a view that nixie no longer has', async () => {
  const ctx = await setupTest();
  const entryID = await ctx.addPassword();
  const result = await ctx.you.act('vault.sign-in', { viewID: 'vue_1', entryID, submit: 'E9' });

  expect(result).toMatchObject({ kind: 'refused', refusal: { kind: 'page-changed' } });
});

test('it refuses a card', async () => {
  const ctx = await setupTest();
  const entryID = await ctx.addCard();

  ctx.pages.show({
    viewID: 'vue_1',
    fields: [buildPageField({ control: 'E2', role: 'password' })],
  });

  const result = await ctx.you.act('vault.sign-in', { viewID: 'vue_1', entryID, submit: 'E9' });

  expect(result).toMatchObject({ kind: 'refused', refusal: { kind: 'wrong-kind' } });
});

test('it presses nothing when a control went since the assistant read the page', async () => {
  const ctx = await setupTest();
  const entryID = await ctx.addPassword();

  ctx.pages.show({
    viewID: 'vue_1',
    fields: [buildPageField({ control: 'E2', role: 'password' })],
    missing: ['E2'],
  });

  const result = await ctx.you.act('vault.sign-in', { viewID: 'vue_1', entryID, submit: 'E9' });

  expect({ result, pressed: ctx.browser.pressed }).toMatchObject({
    result: {
      kind: 'refused',
      refusal: { kind: 'page-changed', message: expect.stringContaining('Nothing was filled.') },
    },
    pressed: [],
  });
});

test('it says that the site may have the password when nixie can’t see where the press led', async () => {
  const ctx = await setupTest();
  const entryID = await ctx.addPassword();

  ctx.pages.show({
    viewID: 'vue_1',
    fields: [buildPageField({ control: 'E2', role: 'password' })],
    landing: null,
  });

  const result = await ctx.you.act('vault.sign-in', { viewID: 'vue_1', entryID, submit: 'E9' });

  expect(result).toMatchObject({
    kind: 'sent',
    outcome: {
      kind: 'failed',
      mayHaveGone: true,
      reason: expect.stringContaining('so the site may have taken it'),
    },
  });
});

test('it withdraws the card of a sign-in when you change the entry', async () => {
  const ctx = await setupTest();
  const entryID = await ctx.addPassword();

  ctx.pages.show({
    viewID: 'vue_1',
    fields: [buildPageField({ control: 'E2', role: 'password' })],
  });

  ctx.asks.add('vault.sign-in');

  await ctx.you.act('vault.sign-in', { viewID: 'vue_1', entryID, submit: 'E9' });
  await ctx.you.act('vault.edit', { entryID, password: 'high-tide-at-noon' });

  const open = await ctx.you.act('kernel.questions', { state: 'open' });

  expect(open).toMatchObject({ kind: 'done', value: [] });
});

test('it signs in to a locked account with the key that a tap brings', async () => {
  const ctx = await setupTest();
  const entryID = await ctx.addPassword();
  const client = await ctx.lockEntry(entryID);

  ctx.pages.show({
    viewID: 'vue_1',
    fields: [buildPageField({ control: 'E2', role: 'password' })],
  });

  const acted = await ctx.actWithTap(client, 'fern', 'vault.sign-in', {
    viewID: 'vue_1',
    entryID,
    submit: 'E9',
  });

  expect({ acted, typed: ctx.browser.typed }).toMatchObject({
    acted: { run: { kind: 'ran' }, result: { kind: 'done', value: { status: 'signed-in' } } },
    typed: [{ control: 'E2', value: 'low-tide-at-dawn' }],
  });
});

test('it asks for your passkey and types nothing of a locked account with no tap', async () => {
  const ctx = await setupTest();
  const entryID = await ctx.addPassword();

  await ctx.lockEntry(entryID);

  ctx.pages.show({
    viewID: 'vue_1',
    fields: [buildPageField({ control: 'E2', role: 'password' })],
  });

  await ctx.you.act(
    'vault.sign-in',
    { viewID: 'vue_1', entryID, submit: 'E9' },
    { waitForOutcomeMs: 0 },
  );

  const card = await ctx.readApproval();

  expect({ card, typed: ctx.browser.typed }).toStrictEqual({
    card: expect.toBeObject(),
    typed: [],
  });
});

test('it leaves the password of a locked account in no row, event, line or file', async () => {
  const ctx = await setupTest();
  const entryID = await ctx.addPassword();
  const client = await ctx.lockEntry(entryID);

  ctx.pages.show({
    viewID: 'vue_1',
    fields: [buildPageField({ control: 'E2', role: 'password' })],
    text: 'You typed {E2}',
    landing: { hasMoved: false },
  });

  await ctx.actWithTap(client, 'fern', 'vault.sign-in', { viewID: 'vue_1', entryID, submit: 'E9' });

  const everything = await ctx.readEverything();

  expect([everything, ...ctx.keptFiles].join('\n')).not.toContain('low-tide-at-dawn');
});
