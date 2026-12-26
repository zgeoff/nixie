import { expect, test } from 'bun:test';
import { buildPageField } from '../test-utils/build-page-field.ts';
import { startEntryHost } from '../test-utils/start-entry-host.ts';

function setupTest() {
  return startEntryHost();
}

test('it types the number, the expiry and the code of a card at the shop you approved', async () => {
  const ctx = await setupTest();
  const entryID = await ctx.addCard();

  ctx.pages.show({
    viewID: 'vue_1',
    fields: [
      buildPageField({ control: 'E1', role: 'card-number' }),
      buildPageField({ control: 'E2', role: 'card-expiry' }),
      buildPageField({ control: 'E3', role: 'card-code' }),
    ],
  });

  const paid = await ctx.you.actByName('safe.pay', { entryID, shop: 'tide.example' });

  expect({ paid, typed: ctx.browser.typed }).toMatchObject({
    paid: { kind: 'done', value: { line: 'filled' } },
    typed: [
      { control: 'E1', value: '4242424242424242' },
      { control: 'E2', value: '04/29' },
      { control: 'E3', value: '737' },
    ],
  });
});

test('it types nothing of a card at another shop than the approved one', async () => {
  const ctx = await setupTest();
  const entryID = await ctx.addCard();

  ctx.pages.show({
    viewID: 'vue_1',
    fields: [buildPageField({ control: 'E1', role: 'card-number' })],
  });

  await ctx.you.actByName('safe.pay', { entryID, shop: 'moss.example' });

  expect(ctx.browser.typed).toStrictEqual([]);
});

test('it types a locked card with the key that a tap brings, and leaves it in no row, event or line', async () => {
  const ctx = await setupTest();
  const entryID = await ctx.addCard();
  const client = await ctx.lockEntry(entryID);

  ctx.pages.show({
    viewID: 'vue_1',
    fields: [
      buildPageField({ control: 'E1', role: 'card-number' }),
      buildPageField({ control: 'E2', role: 'card-expiry' }),
      buildPageField({ control: 'E3', role: 'card-code' }),
    ],
  });

  const paid = await ctx.actWithTap(client, 'fern', 'safe.pay', { entryID, shop: 'tide.example' });
  const written = await ctx.readEverything();

  expect({
    paid,
    typed: ctx.browser.typed.map((typed) => typed.control),
    hasLeaked: written.includes('4242424242424242'),
  }).toMatchObject({
    paid: { result: { kind: 'done', value: { line: 'filled' } } },
    typed: ['E1', 'E2', 'E3'],
    hasLeaked: false,
  });
});

test('it shows a whole locked card with one tap, and opens nothing else', async () => {
  const ctx = await setupTest();
  const cardID = await ctx.addCard();
  const otherID = await ctx.addCard();
  const passwordID = await ctx.addPassword();
  const client = await ctx.lockEntry(cardID);

  await ctx.you.actByName('vault.lock', { entryID: otherID });
  await ctx.you.actByName('vault.lock', { entryID: passwordID });

  const card = await ctx.readEntry(cardID);

  const input = { ref: card?.refs[0] };

  const before = await ctx.you.actByName('secrets.reveal', input);
  const shown = await ctx.actWithTap(client, 'fern', 'secrets.reveal', input);
  const after = await Promise.all([cardID, otherID, passwordID].map((id) => ctx.reveal(id)));

  expect({
    refs: card?.refs.length,
    before: before.kind,
    shown,
    after: after.map((one) => one.kind),
  }).toMatchObject({
    refs: 1,
    before: 'refused',
    shown: {
      result: {
        kind: 'done',
        value: { value: '{"number":"4242424242424242","expiry":"04/29","code":"737"}' },
      },
    },
    after: ['refused', 'refused', 'refused'],
  });
});

test('it asks for another tap to pay with a locked card that you just looked at, and types nothing', async () => {
  const ctx = await setupTest();
  const entryID = await ctx.addCard();
  const client = await ctx.lockEntry(entryID);
  const card = await ctx.readEntry(entryID);

  ctx.pages.show({
    viewID: 'vue_1',
    fields: [
      buildPageField({ control: 'E1', role: 'card-number' }),
      buildPageField({ control: 'E2', role: 'card-expiry' }),
      buildPageField({ control: 'E3', role: 'card-code' }),
    ],
  });

  await ctx.actWithTap(client, 'fern', 'secrets.reveal', { ref: card?.refs[0] });
  await ctx.you.actByName('safe.pay', { entryID, shop: 'tide.example' }, { waitForOutcomeMs: 0 });

  const approval = await ctx.readApproval();

  expect({ approval, typed: ctx.browser.typed }).toStrictEqual({
    approval: expect.toBeObject(),
    typed: [],
  });
});

test('it scrubs the number, the code and the whole of an open card, and nothing of a locked one', async () => {
  const ctx = await setupTest();
  const entryID = await ctx.addCard();

  const whole = '{"number":"4242424242424242","expiry":"04/29","code":"737"}';
  const text = `paid 4242424242424242, code 737, until 04/29: ${whole}`;
  const open = ctx.service.scrubText(text);

  const entry = await ctx.readEntry(entryID);

  await ctx.lockEntry(entryID);

  expect({ open, locked: ctx.service.scrubText(text) }).toStrictEqual({
    open: `paid [card number removed: ${entry?.shortID}], code [card code removed: ${entry?.shortID}], until 04/29: [card removed: ${entry?.shortID}]`,
    locked: text,
  });
});

test('it says that a password was cut out of a text, and whose it was', async () => {
  const ctx = await setupTest();
  const entryID = await ctx.addPassword();
  const entry = await ctx.readEntry(entryID);

  expect(ctx.service.scrubText('typed low-tide-at-dawn')).toBe(
    `typed [password removed: ${entry?.shortID}]`,
  );
});

test('it lists the cards that you keep, each with its label and whether it is locked, and no password', async () => {
  const ctx = await setupTest();
  const entryID = await ctx.addCard();

  await ctx.addPassword();
  await ctx.lockEntry(entryID);

  const cards = await ctx.testHost.host.readPorts(ctx.vault.listCards);

  expect(cards).toStrictEqual([
    {
      entry: { type: 'vault.entry', id: entryID },
      group: { type: 'vault.group', id: expect.any(String) },
      label: 'Blue card',
      version: expect.any(Number),
      isLocked: true,
      refs: [expect.any(String)],
    },
  ]);
});

test('it reads no card of an entry that you forgot, or of one that keeps a password', async () => {
  const ctx = await setupTest();
  const cardID = await ctx.addCard();
  const passwordID = await ctx.addPassword();

  await ctx.you.act('vault.forget', { entryID: cardID });

  const forgotten = await ctx.testHost.host.readPorts((wired) => ctx.vault.readCard(wired, cardID));

  const password = await ctx.testHost.host.readPorts((wired) =>
    ctx.vault.readCard(wired, passwordID),
  );

  expect({ forgotten, password }).toStrictEqual({ forgotten: null, password: null });
});
