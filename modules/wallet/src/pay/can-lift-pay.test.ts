import { expect, test } from 'bun:test';
import { canLiftPay } from './can-lift-pay';

test.each([
  {
    name: 'the page matches',
    total: '8.00 EUR',
    isCardLocked: false,
    isRepeating: false,
    ok: true,
  },
  {
    name: 'the page shows no total',
    total: null,
    isCardLocked: false,
    isRepeating: false,
    ok: false,
  },
  {
    name: 'the page differs',
    total: '9.00 EUR',
    isCardLocked: false,
    isRepeating: false,
    ok: false,
  },
  {
    name: 'the page is in another currency',
    total: '8.00 USD',
    isCardLocked: false,
    isRepeating: false,
    ok: false,
  },
  {
    name: 'the card is locked',
    total: '8.00 EUR',
    isCardLocked: true,
    isRepeating: false,
    ok: false,
  },
  {
    name: 'the purchase repeats',
    total: '8.00 EUR',
    isCardLocked: false,
    isRepeating: true,
    ok: false,
  },
])('#canLiftPay is $ok when $name', (row) => {
  expect(
    canLiftPay({
      total: row.total,
      declared: { value: '8.00', currency: 'EUR' },
      isCardLocked: row.isCardLocked,
      isRepeating: row.isRepeating,
    }),
  ).toBe(row.ok);
});
