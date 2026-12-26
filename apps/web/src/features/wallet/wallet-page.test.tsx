import { expect, test } from 'bun:test';
import { fireEvent, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import invariant from 'tiny-invariant';
import { buildMockActionRecord } from '../../system/test-utils/build-mock-action-record.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { renderWithRouter } from '../../system/test-utils/render-with-router.tsx';
import type { PurchaseDetail, ShownPurchase } from './types.ts';
import { WalletPage } from './wallet-page.tsx';

type SeedPurchase = Partial<ShownPurchase> & Partial<PurchaseDetail>;

function setupTest() {
  const stub = buildStubNixie({
    'wallet.mark-not-charged': {},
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
      renderWithRouter(
        <WalletPage
          cardsPage="/cards"
          linkPayer={(threadID) =>
            threadID === 'garden' ? { label: 'The garden that made it', to: '/garden' } : null
          }
        />,
        {
          nixie: stub.nixie,
          modules: [
            {
              name: 'rules',
              subjects: {
                types: ['rules.rule'],
                name: (subject) => Promise.resolve(`the rule ${subject.id}`),
              },
            },
          ],
        },
      ),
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

  const shops = rendered.getByRole('list', { name: 'Spent per shop' });
  const unpriced = rendered.getByText(/no figure in dollars, because/u);

  expect([cards.textContent, shops.textContent, unpriced.textContent]).toStrictEqual([
    'Travel card28.31 USDForgotten cards4.00 USD',
    'shop.example28.31 USD in 1 purchase',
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
    { allowedBy: 'rule', pageTotal: '42.50 AUD', threadID: 'garden', repeats: 'monthly' },
  ]);

  const rendered = ctx.render();

  const line = await rendered.findByText(/allowed by the rule allow-spending/u);

  const payer = rendered.getByRole('link', { name: 'The garden that made it' });

  expect([line.textContent, payer.getAttribute('href')]).toStrictEqual([
    'page total 42.50 AUD · allowed by the rule allow-spending · repeats monthly',
    '/garden',
  ]);
});

test('it says that you approved a purchase, and that its page showed no total', async () => {
  const ctx = setupTest();

  ctx.setPurchases([{}]);

  const rendered = ctx.render();

  await expect(
    rendered.findByText('no total found · you approved it'),
  ).resolves.toBeInTheDocument();
});

test('it keeps the shop and the price of a purchase whose item you forgot', async () => {
  const ctx = setupTest();

  ctx.setPurchases([{ item: null, charged: null }]);

  const rendered = ctx.render();

  const list = await rendered.findByRole('list', { name: 'Purchases' });

  expect(list.textContent).toStartWith(
    'Something you forgot at shop.example, no figure in dollars, ',
  );
});

test('it marks an unconfirmed purchase as never charged, and shows that you did', async () => {
  const ctx = setupTest();

  ctx.setPurchases([{ status: 'unconfirmed' }]);

  const rendered = ctx.render();

  const button = await rendered.findByRole('button', { name: 'Never charged' });

  ctx.setPurchases([{ status: 'not-charged' }]);

  await ctx.user.click(button);
  await rendered.findByText('You marked it as never charged.');

  expect(ctx.stub.calls.filter((call) => call.clientActionID !== undefined)).toStrictEqual([
    {
      operation: 'wallet.mark-not-charged',
      input: { purchaseID: 'purchase-0' },
      clientActionID: expect.any(String),
    },
  ]);
});

test('it links to the page of the cards, and has no button that forgets a purchase', async () => {
  const ctx = setupTest();

  ctx.setPurchases([{}]);

  const rendered = ctx.render();

  await rendered.findByRole('list', { name: 'Purchases' });

  expect({
    cards: rendered.getByRole('link', { name: 'Vault' }).getAttribute('href'),
    buttons: rendered.queryAllByRole('button'),
  }).toStrictEqual({ cards: '/cards', buttons: [] });
});

test('it loads the purchases again when you press the button after a failed read', async () => {
  const ctx = setupTest();
  const gate = ctx.stub.hold('wallet.read');

  gate.reject(new Error('gone'));

  const rendered = ctx.render();

  const [again] = await rendered.findAllByRole('button', { name: 'Load it again' });

  ctx.setPurchases([]);
  ctx.stub.release('wallet.read');

  invariant(again, 'a failed read has a button');

  await ctx.user.click(again);

  await expect(
    rendered.findByRole('list', { name: 'Spent per card' }),
  ).resolves.toBeInTheDocument();
});
