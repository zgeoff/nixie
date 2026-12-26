import { expect, test } from 'bun:test';
import { isSameMoney } from './is-same-money.ts';

test.each([
  { total: ['8.00', 'EUR'], declared: ['8.00', 'EUR'], expected: true },
  { total: ['8.01', 'EUR'], declared: ['8.00', 'EUR'], expected: false },
  { total: ['8.00', 'USD'], declared: ['8.00', 'EUR'], expected: false },
  { total: ['8.00', null], declared: ['8.00', 'USD'], expected: true },
  { total: ['8.00', null], declared: ['8.00', 'CAD'], expected: true },
  { total: ['8.00', null], declared: ['8.01', 'USD'], expected: false },
  { total: ['8.00', null], declared: ['8.00', 'EUR'], expected: false },
  { total: ['800.00', null], declared: ['800', 'CLP'], expected: true },
  { total: ['800.00', null], declared: ['801', 'CLP'], expected: false },
] as const)('it compares $total with $declared as $expected', (row) => {
  const [amount, currency] = row.total;
  const [declaredAmount, declaredCurrency] = row.declared;

  expect(
    isSameMoney({ amount, currency }, { amount: declaredAmount, currency: declaredCurrency }),
  ).toBe(row.expected);
});
