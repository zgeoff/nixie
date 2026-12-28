import { expect, test } from 'bun:test';
import { buildPageField } from '../test-utils/build-page-field.ts';
import { startEntryHost } from '../test-utils/start-entry-host.ts';

function setupTest() {
  return startEntryHost();
}

test('it erases the entry and its password, keeps the ID and the group, and signs out of the sites', async () => {
  const ctx = await setupTest();
  const entryID = await ctx.addPassword();
  const forgotten = await ctx.you.act('vault.forget', { entryID });
  const entry = await ctx.readEntry(entryID);

  await ctx.testHost.runWorker('secrets.remove-secrets');

  const everything = await ctx.readEverything();

  const left = ['Tide shop', 'marlow@post.example', 'low-tide-at-dawn'].filter((text) =>
    everything.includes(text),
  );

  expect({ forgotten, entry, left, cleared: ctx.pages.cleared }).toMatchObject({
    forgotten: { kind: 'done' },
    entry: {
      entryID,
      shortID: expect.stringMatching(/^acc_/u),
      groupID: expect.any(String),
      label: null,
      username: null,
      sites: [],
      refs: [],
      isForgotten: true,
    },
    left: ['Tide shop', 'marlow@post.example'],
    cleared: [['https://tide.example']],
  });
});

test('it leaves a failed fill page to its own retention policy', async () => {
  const ctx = await setupTest();
  const entryID = await ctx.addPassword();

  ctx.pages.show({
    viewID: 'vue_1',
    fields: [buildPageField({ control: 'E2', role: 'password' })],
    text: 'That did not work, wren',
    landing: { hasMoved: false },
  });

  await ctx.you.act('vault.sign-in', { viewID: 'vue_1', entryID, submit: 'E9' });

  const before = await ctx.countKeptPages();

  await ctx.you.act('vault.forget', { entryID });

  const after = await ctx.countKeptPages();

  expect({ before, after }).toStrictEqual({ before: 1, after: 1 });
});

test('it forgets a locked entry with no tap, and tells the rules that a lock ends', async () => {
  const ctx = await setupTest();
  const entryID = await ctx.addPassword();

  await ctx.lockEntry(entryID);

  const forgotten = await ctx.you.act('vault.forget', { entryID });

  const heard = ctx.ruled.find((ruled) => ruled.operation === 'vault.forget');

  const lockCount = await ctx.readLockKeyCount();

  expect({ forgotten, effects: heard?.effects, lockCount }).toMatchObject({
    forgotten: { kind: 'done' },
    effects: ['vault.forget', 'vault.end-locked'],
    lockCount: 0,
  });
});

test('it clears no site for a card', async () => {
  const ctx = await setupTest();
  const entryID = await ctx.addCard();

  await ctx.you.act('vault.forget', { entryID });

  expect(ctx.pages.cleared).toStrictEqual([]);
});

test('it withdraws the card of a sign-in once you forgot its account', async () => {
  const ctx = await setupTest();
  const entryID = await ctx.addPassword();

  ctx.pages.show({
    viewID: 'vue_1',
    fields: [buildPageField({ control: 'E2', role: 'password' })],
  });

  ctx.asks.add('vault.sign-in');

  await ctx.you.act('vault.sign-in', { viewID: 'vue_1', entryID, submit: 'E9' });

  const card = await ctx.readApproval();

  await ctx.you.act('vault.forget', { entryID });

  const answered = await ctx.you.act('kernel.answer', card);

  expect({ answered, typed: ctx.browser.typed }).toMatchObject({
    answered: { kind: 'done', value: { kind: 'closed', state: { kind: 'withdrawn' } } },
    typed: [],
  });
});
