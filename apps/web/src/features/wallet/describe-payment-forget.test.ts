import { expect, test } from 'bun:test';
import { runRead } from '../../system/act/run-read.ts';
import { buildMockActionRecord } from '../../system/test-utils/build-mock-action-record.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { pickField } from '../../system/utils/pick-field.ts';
import { describePaymentForget } from './describe-payment-forget.ts';

function setupTest() {
  const stub = buildStubNixie({});

  // One purchase to a page, in this order.
  const purchases = [
    { purchaseID: 'purchase-2', actionID: 'action-2' },
    { purchaseID: 'purchase-1', actionID: 'action-1' },
  ];

  stub.updateValueByInput('wallet.read', (input) => {
    const before = pickField(input, 'before');
    const index = purchases.findIndex((one) => one.purchaseID === before) + 1;
    const shown = purchases.slice(index, index + 1);

    return {
      month: '2027-01',
      cards: [],
      purchases: [],
      repeating: [],
      next: index + 1 < purchases.length ? (shown[0]?.purchaseID ?? null) : null,
      page: {
        shops: [],
        forgottenCards: '0.00 USD',
        unpriced: 0,
        details: shown.map((one) => ({
          purchaseID: one.purchaseID,
          actionID: one.actionID,
          pageTotal: null,
          threadID: null,
        })),
      },
    };
  });

  return {
    stub,
    describe: (type: string, id: string, operation: string) => {
      stub.updateValue('kernel.activity', {
        records: [buildMockActionRecord({ id, operation })],
        nextAfterSeq: 1,
        nextBeforeSeq: null,
        hasMore: false,
        isStoppedEarly: false,
      });

      return describePaymentForget({ type, id }, (name, input) => runRead(stub.nixie, name, input));
    },
  };
}

test('it forgets what a payment bought, and says that the amounts stay, however old the payment is', async () => {
  const ctx = setupTest();

  const described = await ctx.describe('kernel.action', 'action-1', 'wallet.pay');

  expect(described).toStrictEqual({
    lines: [
      {
        sentence:
          'nixie forgets what this payment bought. The amounts, the shop and the date stay on the Wallet page, so each total stays right.',
        items: [],
      },
    ],
    forget: { operation: 'wallet.forget', input: { purchaseID: 'purchase-1' } },
  });
});

test.each([
  {
    name: 'a payment that made no purchase',
    type: 'kernel.action',
    id: 'action-9',
    operation: 'wallet.pay',
  },
  { name: 'another action', type: 'kernel.action', id: 'action-1', operation: 'garden.water' },
  {
    name: 'a subject that is no action',
    type: 'garden.bed',
    id: 'action-1',
    operation: 'wallet.pay',
  },
])('it says nothing of $name', async (row) => {
  const ctx = setupTest();

  const described = await ctx.describe(row.type, row.id, row.operation);

  expect(described).toBeNull();
});
