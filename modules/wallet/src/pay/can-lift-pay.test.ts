import { expect, test } from 'bun:test';
import { canLiftPay } from './can-lift-pay';

test.each([
  {
    name: 'the page matches',
    total: '8.00 EUR',
    isCardLocked: false,
    isRepeating: false,
    hasBudget: true,
    ok: true,
  },
  {
    name: 'the page shows no total',
    total: null,
    isCardLocked: false,
    isRepeating: false,
    hasBudget: true,
    ok: false,
  },
  {
    name: 'the page differs',
    total: '9.00 EUR',
    isCardLocked: false,
    isRepeating: false,
    hasBudget: true,
    ok: false,
  },
  {
    name: 'the page is in another currency',
    total: '8.00 USD',
    isCardLocked: false,
    isRepeating: false,
    hasBudget: true,
    ok: false,
  },
  {
    name: 'the card is locked',
    total: '8.00 EUR',
    isCardLocked: true,
    isRepeating: false,
    hasBudget: true,
    ok: false,
  },
  {
    name: 'the purchase repeats',
    total: '8.00 EUR',
    isCardLocked: false,
    isRepeating: true,
    hasBudget: true,
    ok: false,
  },
  {
    name: 'the card has no budget',
    total: '8.00 EUR',
    isCardLocked: false,
    isRepeating: false,
    hasBudget: false,
    ok: false,
  },
])('#canLiftPay is $ok when $name', (row) => {
  expect(
    canLiftPay({
      total: row.total,
      declared: { value: '8.00', currency: 'EUR' },
      isCardLocked: row.isCardLocked,
      isRepeating: row.isRepeating,
      hasBudget: row.hasBudget,
    }),
  ).toBe(row.ok);
});
