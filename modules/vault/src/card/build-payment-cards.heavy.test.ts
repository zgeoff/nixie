import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { startTestVault } from '../test-utils/start-test-vault';
import { buildPaymentCards } from './build-payment-cards';

async function setupTest() {
  const api = await startTestVault();

  const cards = buildPaymentCards(api.vault);

  cards.bindCards(true);

  return { api, cards };
}

test('it hands the fill the current card with its protected values and no held key', async () => {
  const ctx = await setupTest();

  const secret = { number: '4242424242424242', expiry: '11/33', code: '672' };

  const added = await ctx.api.vault.addCard({
    label: 'Art supplies',
    secret,
    group: undefined,
    guard: () => Promise.resolve(true),
  });

  invariant(added.kind === 'added');

  const entry = await ctx.cards.readEntryFacts(added.account);

  invariant(entry);

  const filled = await ctx.cards.fillCard(
    {
      account: entry.account,
      entryID: entry.entryID,
      expectedVersion: entry.version,
      sender: { top: 'https://studio.example.test', picked: () => [] },
      scans: {
        scan: () => Promise.resolve({ kind: 'pass' }),
        scanText: () => Promise.resolve({ kind: 'pass' }),
        scanCookies: () => Promise.resolve({ kind: 'pass' }),
      },
    },
    (fill) =>
      Promise.resolve({
        secret: fill.secret,
        held: fill.held.map((value) => value.kind),
        holdsKey: fill.holdsKey,
      }),
  );

  expect(filled).toStrictEqual({
    kind: 'filled',
    result: { secret, held: ['card_number', 'card_code'], holdsKey: false },
  });
});
