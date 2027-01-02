import { expect, test } from 'bun:test';
import { formatAmount } from './format-amount.ts';

test.each([
  [14.1, '$14.10, about €13.01'],
  [0, '$0.00, about €0.00'],
  [600, '$600.00, about €553.51'],
  [0.004, 'under $0.01, under €0.01'],
  [0.0105, '$0.01, under €0.01'],
])('it shows %s dollars with the rough amount in the second currency', (dollars, text) => {
  const shown = { currency: 'EUR', rate: { dollars: '1.084', date: '2026-11-03' } };

  expect(formatAmount(dollars, shown)).toBe(text);
});

test.each([
  { name: 'with no second currency', shown: null },
  { name: 'with no rate yet', shown: { currency: 'EUR', rate: null } },
])('it shows dollars alone $name', (row) => {
  expect(formatAmount(12.4, row.shown)).toBe('$12.40');
});

test('it shows a positive conversion under one yen without rounding it to zero', () => {
  const shown = { currency: 'JPY', rate: { dollars: '0.0065', date: '2026-11-03' } };

  expect(formatAmount(0.002, shown)).toBe('under $0.01, under ¥1');
});
