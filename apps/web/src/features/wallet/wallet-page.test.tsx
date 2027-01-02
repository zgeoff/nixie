import { expect, test } from 'bun:test';
import { fireEvent, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import invariant from 'tiny-invariant';
import { buildMockActionRecord } from '../../system/test-utils/build-mock-action-record.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { reconnectBrowser } from '../../system/test-utils/reconnect-browser.ts';
import { renderWithRouter } from '../../system/test-utils/render-with-router.tsx';
import { buildMockWallet } from './test-utils/build-mock-wallet.ts';
import type { PurchaseDetail, ShownPurchase } from './types.ts';
import { WalletPage } from './wallet-page.tsx';

type SeedPurchase = Partial<ShownPurchase> & Partial<PurchaseDetail>;

function setupTest() {
  const stub = buildStubNixie({
    'wallet.mark-not-charged': {},
    'wallet.forget': {},
    'kernel.activity': {
      records: [
        buildMockActionRecord({
          id: 'action-9',
          operation: 'wallet.pay',
          rulings: [
            {
              atMs: 0,
              phase: 'commit',
              check: 'attempt',
              ruling: {
                kind: 'allow',
                reason: {
                  text: 'allowed',
                  credits: [{ item: { type: 'rules.rule', id: 'allow-spending' }, version: 1 }],
                },
              },
            },
          ],
        }),
      ],
      nextAfterSeq: 1,
      nextBeforeSeq: null,
      hasMore: false,
      isStoppedEarly: false,
    },
  });

  const setPurchases = (seeds: readonly SeedPurchase[]) => {
    const purchases = seeds.map((seed, index) => ({
      purchaseID: `purchase-${String(index)}`,
      atMs: 1_800_000_000_000,
      shop: 'shop.example',
      amount: '42.50 AUD',
      charged: '28.31 USD',
      status: 'paid' as const,
      item: 'Replacement kettle',
      allowedBy: 'approval' as const,
      repeats: null,
      pageTotal: null,
      actionID: 'action-9',
      threadID: null,
      ...seed,
    }));

    stub.updateValue('wallet.read', {
      month: '2027-01',
      cards: [
        {
          entryID: 'card-1',
          label: 'Travel card',
          groupID: 'group-1',
          isLocked: false,
          spent: '28.31 USD',
        },
      ],
      purchases: purchases.map((one) => ({
        purchaseID: one.purchaseID,
        atMs: one.atMs,
        shop: one.shop,
        amount: one.amount,
        charged: one.charged,
        status: one.status,
        item: one.item,
        allowedBy: one.allowedBy,
        repeats: one.repeats,
      })),
      repeating: [],
      next: null,
      page: {
        shops: [{ shop: 'shop.example', spent: '28.31 USD', purchases: 1 }],
        forgottenCards: '4.00 USD',
        unpriced: 2,
        details: purchases.map((one) => ({
          purchaseID: one.purchaseID,
          pageTotal: one.pageTotal,
          actionID: one.actionID,
          threadID: one.threadID,
        })),
      },
    });
  };

  return {
    stub,
    setPurchases,
    user: userEvent.setup(),
    render: () =>
      renderWithRouter(<WalletPage cardsPage="/cards" />, {
        nixie: stub.nixie,
        modules: [
          {
            name: 'threads',
            describeThread: (source) => {
              const origin =
                source.threadID === 'garden'
                  ? { label: 'The garden that made it', to: '/threads/garden' }
                  : null;

              return Promise.resolve(origin);
            },
          },
          {
            name: 'rules',
            subjects: {
              types: ['rules.rule'],
              name: (subject) => Promise.resolve(`the rule ${subject.id}`),
            },
          },
        ],
      }),
    readMonths: () =>
      stub.calls.flatMap((call) =>
        call.operation === 'wallet.read' &&
        typeof call.input === 'object' &&
        call.input !== null &&
        'month' in call.input
          ? [call.input.month]
          : [],
      ),
  };
}

test('it shows what each card and shop spent this month, and counts the purchases with no price', async () => {
  const ctx = setupTest();

  ctx.setPurchases([{}]);

  const rendered = ctx.render();

  const cards = await rendered.findByRole('list', { name: 'Spent per card' });

  const cardTotals = cards.textContent;

  await ctx.user.click(rendered.getByRole('button', { name: 'By shop' }));

  const shops = rendered.getByRole('list', { name: 'Spent per shop' });
  const unpriced = rendered.getByText(/no figure in dollars, because/u);

  expect([cardTotals, shops.textContent, unpriced.textContent]).toStrictEqual([
    'Travel card28.31 USDForgotten cards4.00 USD',
    'shop.example1 purchase28.31 USD',
    '2 purchases have no figure in dollars, because nixie had no exchange rate for the day.',
  ]);
});

test('it opens on the month of its clock, and reads the month that you pick', async () => {
  const ctx = setupTest();

  ctx.setPurchases([]);

  const rendered = ctx.render();

  const month = await rendered.findByLabelText('Month');

  const opened = month.getAttribute('value');

  fireEvent.change(month, { target: { value: '2026-11' } });

  await waitFor(() => {
    expect(ctx.readMonths()).toStrictEqual(['2027-01', '2026-11']);
  });

  expect(opened).toBe('2027-01');
});

test('it lists a purchase with the rule that allowed it, its page total and where it was made', async () => {
  const ctx = setupTest();

  ctx.setPurchases([
    { allowedBy: 'rule', pageTotal: '46.25 AUD', threadID: 'garden', repeats: 'monthly' },
  ]);

  const rendered = ctx.render();

  const line = await rendered.findByText(/Allowed by the rule allow-spending/u);

  const payer = await rendered.findByRole('link', {
    name: 'View in Yap · The garden that made it',
  });

  expect(rendered.getByText('Checkout total 46.25 AUD')).toBeVisible();
  expect(rendered.getByText('Repeats monthly')).toBeVisible();

  expect([line.textContent, payer.getAttribute('href')]).toStrictEqual([
    'Allowed by the rule allow-spending',
    '/threads/garden',
  ]);
});

test('it shows the amount once when the checkout matches', async () => {
  const ctx = setupTest();

  ctx.setPurchases([{ pageTotal: '42.50 AUD' }]);

  const page = ctx.render();

  await page.findByText('42.50 AUD');

  expect(page.queryByText('No checkout total')).toBeNull();
  expect(page.queryByText('Checkout total 42.50 AUD')).toBeNull();
});

test('it says that you approved a purchase, and that its page showed no total', async () => {
  const ctx = setupTest();

  ctx.setPurchases([{}]);

  const rendered = ctx.render();

  await expect(rendered.findByText('No checkout total')).resolves.toBeInTheDocument();
});

test('it keeps the shop and the price of a purchase whose item you forgot', async () => {
  const ctx = setupTest();

  ctx.setPurchases([{ item: null, charged: null }]);

  const rendered = ctx.render();

  const list = await rendered.findByRole('list', { name: 'Purchases' });

  expect(within(list).getByText('Something you forgot')).toBeVisible();
  expect(within(list).getByText('shop.example')).toBeVisible();
  expect(within(list).getByText('No USD estimate')).toBeVisible();
});

test('it marks an unconfirmed purchase as never charged, and shows that you did', async () => {
  const ctx = setupTest();

  ctx.setPurchases([{ status: 'unconfirmed' }]);

  const rendered = ctx.render();

  const button = await rendered.findByRole('button', { name: 'Never charged' });

  ctx.setPurchases([{ status: 'not-charged' }]);

  await ctx.user.click(button);

  expect(rendered.getByRole('dialog', { name: 'Mark as never charged?' })).toHaveTextContent(
    'shop.example',
  );

  await ctx.user.click(rendered.getByRole('button', { name: 'Mark as never charged' }));
  await rendered.findByText('You marked it as never charged.');

  expect(ctx.stub.calls.filter((call) => call.clientActionID !== undefined)).toStrictEqual([
    {
      operation: 'wallet.mark-not-charged',
      input: { purchaseID: 'purchase-0' },
      clientActionID: expect.any(String),
    },
  ]);
});

test('it forgets what you bought only after confirmation and keeps the shop and amount', async () => {
  const ctx = setupTest();

  ctx.setPurchases([{}]);

  const rendered = ctx.render();

  const button = await rendered.findByRole('button', { name: 'Actions for Replacement kettle' });

  expect(rendered.getByText('You approved it')).toBeVisible();
  expect(rendered.getByRole('link', { name: 'Vault' })).toHaveAttribute('href', '/cards');

  await ctx.user.click(button);
  await ctx.user.click(rendered.getByRole('menuitem', { name: 'Forget item' }));

  expect(rendered.getByRole('button', { name: 'Keep' })).toHaveFocus();

  await ctx.user.keyboard('{Escape}');

  expect(rendered.getByRole('button', { name: 'Actions for Replacement kettle' })).toHaveFocus();

  await ctx.user.keyboard('{Enter}{Enter}');
  await ctx.user.click(rendered.getByRole('button', { name: 'Keep' }));

  expect(rendered.getByRole('button', { name: 'Actions for Replacement kettle' })).toHaveFocus();
  expect(ctx.stub.calls.filter((call) => call.operation === 'wallet.forget')).toStrictEqual([]);

  await ctx.user.click(rendered.getByRole('button', { name: 'Actions for Replacement kettle' }));
  await ctx.user.click(rendered.getByRole('menuitem', { name: 'Forget item' }));

  expect(rendered.getByRole('dialog', { name: 'Forget item?' })).toHaveTextContent(
    'The shop, date and amounts stay.',
  );

  await ctx.user.click(rendered.getByRole('button', { name: 'Forget for good' }));
  await rendered.findByText('Something you forgot');

  const purchases = within(rendered.getByRole('list', { name: 'Purchases' }));

  expect(purchases.getByText('shop.example')).toBeVisible();
  expect(purchases.getByText('About 28.31 USD')).toBeVisible();
  expect(purchases.getByText('42.50 AUD')).toBeVisible();
  expect(rendered.queryByText('Replacement kettle')).toBeNull();

  expect(ctx.stub.calls.filter((call) => call.clientActionID !== undefined)).toStrictEqual([
    {
      operation: 'wallet.forget',
      input: { purchaseID: 'purchase-0' },
      clientActionID: expect.any(String),
    },
  ]);
});

test('it lets you forget an older purchase without changing the newest one', async () => {
  const ctx = setupTest();
  const newest = buildMockWallet('New watering can');
  const older = buildMockWallet('Trellis');
  const [purchase] = older.purchases;

  invariant(purchase !== undefined, 'the wallet holds one purchase');

  ctx.stub.updateValueByInput('wallet.read', (input) =>
    typeof input === 'object' && input !== null && 'before' in input
      ? {
          ...older,
          purchases: [{ ...purchase, purchaseID: 'older' }],
        }
      : { ...newest, next: 'purchase-1' },
  );

  const rendered = ctx.render();

  const more = await rendered.findByRole('button', { name: 'Older purchases' });

  await ctx.user.click(more);

  const item = await rendered.findByText('Trellis');

  const row = item.closest('li');

  invariant(row !== null, 'one row per purchase');

  await ctx.user.click(within(row).getByRole('button', { name: 'Actions for Trellis' }));
  await ctx.user.click(within(row).getByRole('menuitem', { name: 'Forget item' }));
  await ctx.user.click(within(row).getByRole('button', { name: 'Forget for good' }));
  await rendered.findByText('Something you forgot');

  expect(rendered.getByText('New watering can')).toBeVisible();

  expect(ctx.stub.calls.find((call) => call.operation === 'wallet.forget')?.input).toStrictEqual({
    purchaseID: 'older',
  });
});

test('it loads the purchases again when you press the button after a failed read', async () => {
  const ctx = setupTest();
  const gate = ctx.stub.hold('wallet.read');

  gate.reject(new Error('gone'));

  const rendered = ctx.render();

  const [again] = await rendered.findAllByRole('button', { name: 'Try again' });

  ctx.setPurchases([]);
  ctx.stub.release('wallet.read');

  invariant(again, 'a failed read has a button');

  await ctx.user.click(again);

  await expect(
    rendered.findByRole('list', { name: 'Spent per card' }),
  ).resolves.toBeInTheDocument();
});

test('it lets you cancel marking a purchase without changing the wallet', async () => {
  const ctx = setupTest();

  ctx.setPurchases([{ status: 'unconfirmed' }]);

  const rendered = ctx.render();

  const button = await rendered.findByRole('button', { name: 'Never charged' });

  await ctx.user.click(button);
  await ctx.user.keyboard('{Escape}');

  expect(rendered.getByRole('button', { name: 'Never charged' })).toHaveFocus();
  expect(ctx.stub.calls.filter((call) => call.clientActionID !== undefined)).toStrictEqual([]);
});

test('it shows the original amount when nixie had no exchange rate', async () => {
  const ctx = setupTest();

  ctx.setPurchases([{ charged: null, amount: '2400 JPY' }]);

  const rendered = ctx.render();

  const list = await rendered.findByRole('list', { name: 'Purchases' });

  expect(list).toHaveTextContent('2400 JPY');
});

test('it keeps recent purchases visible when the older page fails and retries that page', async () => {
  const ctx = setupTest();
  const newest = buildMockWallet('Seed tray');

  ctx.stub.updateValue('wallet.read', { ...newest, next: 'purchase-1' });

  const rendered = ctx.render();

  const more = await rendered.findByRole('button', { name: 'Older purchases' });

  ctx.stub.updateResult('wallet.read', {
    kind: 'failed',
    reason: 'The read failed.',
    actionID: 'action-2',
  });

  await ctx.user.click(more);
  await rendered.findByText(/^The older purchases did not load\./u);

  expect(rendered.getByText('Seed tray')).toBeVisible();

  const older = buildMockWallet('Bird feeder');
  const [purchase] = older.purchases;

  invariant(purchase !== undefined, 'the wallet holds one purchase');

  ctx.stub.updateValue('wallet.read', {
    ...older,
    purchases: [{ ...purchase, purchaseID: 'older' }],
  });

  await ctx.user.click(rendered.getByRole('button', { name: 'Older purchases' }));
  await rendered.findByText('Bird feeder');

  expect(rendered.getByText('Seed tray')).toBeVisible();
  expect(ctx.stub.calls.at(-1)?.input).toStrictEqual({ before: 'purchase-1', limit: 50 });
});

test('it shows an empty wallet without implying any cards were forgotten', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('wallet.read', { ...buildMockWallet(null), purchases: [] });

  const rendered = ctx.render();

  await rendered.findByText('You have no cards in the Vault.');
  await rendered.findByText('nixie hasn’t made any purchases yet.');

  expect(rendered.queryByText('Forgotten cards')).toBeNull();
});

test('it lets you expand a long list of shops for the month', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('wallet.read', {
    ...buildMockWallet('Cane basket'),
    page: {
      shops: ['reed', 'grass', 'pine', 'cedar', 'fir', 'ash'].map((name) => ({
        shop: `${name}.example`,
        spent: '8.00 USD',
        purchases: 2,
      })),
      forgottenCards: '0.00 USD',
      unpriced: 0,
      details: [],
    },
  });

  const rendered = ctx.render();

  const byShop = await rendered.findByRole('button', { name: 'By shop' });

  await ctx.user.click(byShop);

  const shops = within(rendered.getByRole('list', { name: 'Spent per shop' }));

  expect(shops.getAllByRole('listitem')).toHaveLength(5);

  await ctx.user.click(rendered.getByRole('button', { name: 'Show all 6 shops' }));

  expect(shops.getAllByRole('listitem')).toHaveLength(6);
  expect(shops.getAllByText('2 purchases')).toHaveLength(6);
});

test('it keeps the spending on screen while it reads the month that you pick', async () => {
  const ctx = setupTest();

  ctx.setPurchases([{}]);

  const rendered = ctx.render();

  await rendered.findByText('Travel card');

  const gate = ctx.stub.hold('wallet.read');

  fireEvent.change(rendered.getByLabelText('Month'), { target: { value: '2026-11' } });

  await rendered.findByText('Loading the month…');

  expect(rendered.getByText('Travel card')).toBeVisible();

  gate.resolve();

  await waitFor(() => {
    expect(rendered.queryByText('Loading the month…')).toBeNull();
  });
});

test('it keeps the spending and the purchases on screen when reading them again fails', async () => {
  const ctx = setupTest();

  ctx.setPurchases([{}]);

  const rendered = ctx.render();

  await rendered.findByText('Replacement kettle');
  await rendered.findByText('Travel card');

  ctx.stub.updateResult('wallet.read', { kind: 'unreachable', operation: 'wallet.read' });

  reconnectBrowser();

  await rendered.findByText(/^The spending did not load\./u);
  await rendered.findByText(/^The purchases did not load\./u);

  expect(rendered.getByText('Travel card')).toBeVisible();
  expect(rendered.getByText('Replacement kettle')).toBeVisible();
  expect(rendered.getAllByRole('button', { name: 'Try again' })).toHaveLength(2);
});
