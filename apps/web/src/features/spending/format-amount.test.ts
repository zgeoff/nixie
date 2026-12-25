import { expect, test } from 'bun:test';
import { formatAmount } from './format-amount.ts';

test.each([
  [14.1, '$14.10, about €13.01'],
  [0, '$0.00, about €0.00'],
  [600, '$600.00, about €553.51'],
  [0.004, 'under $0.01, about under €0.01'],
])('it shows %s dollars with the rough amount in the second currency', (dollars, text) => {
  const shown = { currency: 'EUR', rate: { dollars: '1.084', date: '2026-11-03' } };

  expect(formatAmount(dollars, shown)).toBe(text);
});

test.each([
  { name: 'in an app with no rates', shown: null },
  { name: 'with no second currency', shown: { currency: null, rate: null } },
  { name: 'with no rate for the currency', shown: { currency: 'EUR', rate: null } },
  {
    name: 'with a rate of nothing',
    shown: { currency: 'EUR', rate: { dollars: '0', date: '2026-11-03' } },
  },
])('it shows dollars alone $name', (row) => {
  expect(formatAmount(12.4, row.shown)).toBe('$12.40');
});
