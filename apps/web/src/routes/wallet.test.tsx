import { expect, test } from 'bun:test';
import { waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createDeviceSession } from '../test-utils/create-device-session';
import { vaultStore } from '../test-utils/mocks/vault-store';
import { walletStore } from '../test-utils/mocks/wallet-store';
import { renderRoute } from '../test-utils/render-route';

async function setupTest() {
  await createDeviceSession();

  await vaultStore.groups.create({ shortID: 'g-default', name: 'default', isDefault: true });

  await vaultStore.entries.create({
    account: 'c4',
    kind: 'card',
    label: 'Travel card',
    group: 'default',
    origins: [],
    password: JSON.stringify({ number: '4929111122223333', expiry: '12/31', code: '58173' }),
  });

  const thisMonth = new Date().toISOString().slice(0, 7);

  return { user: userEvent.setup(), at: `${thisMonth}-02T10:42:00.000Z` };
}

test('it shows what each card and merchant spent this month', async () => {
  const ctx = await setupTest();

  await walletStore.purchases.create({
    shortID: 'p7k2m9',
    at: ctx.at,
    merchant: 'shop.example',
    item: 'Replacement kettle',
    charged: '28.31',
    pageTotal: '42.50 AUD',
    card: 'c4',
  });

  const rendered = renderRoute('/wallet');

  const cards = await rendered.findByRole('list', { name: 'Spent per card' });
  const merchants = await rendered.findByRole('list', { name: 'Spent per merchant' });

  expect([cards.textContent, merchants.textContent]).toStrictEqual([
    expect.toInclude('Travel card28.31 USD'),
    expect.toInclude('shop.example28.31 USD in 1 purchase'),
  ]);
});

test('it lists a purchase with what allowed it and its page total', async () => {
  const ctx = await setupTest();

  await walletStore.purchases.create({
    shortID: 'p7k2m9',
    at: ctx.at,
    merchant: 'shop.example',
    item: 'Replacement kettle',
    charged: '28.31',
    pageTotal: '42.50 AUD',
    card: 'c4',
    origin: { kind: 'task', task: 'k2' },
  });

  const rendered = renderRoute('/wallet');

  const list = await rendered.findByRole('list', { name: 'Purchases' });

  expect(list.textContent).toInclude('page total 42.50 AUD · allowed by the rule allow-spending');
});

test('it says that a purchase has no total when the page showed none', async () => {
  const ctx = await setupTest();

  await walletStore.purchases.create({
    shortID: 'p1',
    at: ctx.at,
    merchant: 'shop.example',
    item: 'A mug',
    card: 'c4',
  });

  const rendered = renderRoute('/wallet');

  const list = await rendered.findByRole('list', { name: 'Purchases' });

  expect(list.textContent).toInclude('no total found');
});

test('it marks an unconfirmed purchase as never charged', async () => {
  const ctx = await setupTest();

  await walletStore.purchases.create({
    shortID: 'p9',
    at: ctx.at,
    merchant: 'shop.example',
    item: 'A mug',
    charged: '9.00',
    status: 'unconfirmed',
    card: 'c4',
  });

  const rendered = renderRoute('/wallet');

  const button = await rendered.findByRole('button', { name: 'Never charged' });

  await waitFor(() => {
    expect(button).toBeEnabled();
  });

  await ctx.user.click(button);

  await waitFor(() => {
    expect(walletStore.purchases.all().map((purchase) => purchase.status)).toStrictEqual([
      'not_charged',
    ]);
  });
});
