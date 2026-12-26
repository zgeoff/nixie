import { expect, test } from 'bun:test';
import { parseMoneyAmount } from './parse-money-amount.ts';

test.each([
  { text: '8.00', currency: 'EUR', expected: '8.00' },
  { text: '8', currency: 'EUR', expected: '8.00' },
  { text: '8,5', currency: 'EUR', expected: '8.50' },
  { text: '1,234.50', currency: 'USD', expected: '1234.50' },
  { text: '1.234,50', currency: 'EUR', expected: '1234.50' },
  { text: '1 234,50', currency: 'EUR', expected: '1234.50' },
  { text: '1,234', currency: 'USD', expected: '1234.00' },
  { text: '1.234.567', currency: 'USD', expected: '1234567.00' },
  { text: '1500', currency: 'JPY', expected: '1500' },
  { text: '1.500', currency: 'JPY', expected: '1500' },
  { text: '8.001', currency: 'EUR', expected: '8001.00' },
  { text: '8.0001', currency: 'EUR', expected: null },
  { text: 'abc', currency: 'EUR', expected: null },
  { text: '8.00', currency: 'XXXX', expected: null },
])('#parseMoneyAmount reads $text in $currency as $expected', (row) => {
  expect(parseMoneyAmount(row.text, row.currency)).toBe(row.expected);
});
