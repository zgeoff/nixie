import { expect, test } from 'bun:test';
import { findPageTotal } from './find-page-total';

test.each([
  { text: 'Total: €8.00', expected: '8.00 EUR' },
  { text: 'Order total\n8,00 EUR', expected: '8.00 EUR' },
  { text: 'Total EUR 8.00', expected: '8.00 EUR' },
  { text: 'Subtotal €7.00\nTax €1.00\nTotal €8.00', expected: '8.00 EUR' },
  { text: 'Total £1,234.50', expected: '1234.50 GBP' },
  { text: 'Total 8.00 USD\nPay now', expected: '8.00 USD' },
  { text: 'Total US$8.00', expected: '8.00 USD' },
  { text: 'Total €8.00\nAmount due €8.00', expected: '8.00 EUR' },
  { text: 'Order total 8.00 USD, due today 8.00 USD', expected: '8.00 USD' },
])('#findPageTotal reads $expected from the text', (row) => {
  expect(findPageTotal(row.text)).toBe(row.expected);
});

test.each([
  { name: 'a dollar sign alone', text: 'Total $8.00' },
  { name: 'a yen sign alone', text: 'Total ¥800' },
  { name: 'an amount with no currency', text: 'Total 8.00' },
  { name: 'no total label', text: 'Price €8.00' },
  { name: 'two different totals', text: 'Total today €8.00\nTotal €10.00' },
  { name: 'only a subtotal', text: 'Subtotal €7.00' },
  { name: 'only a saving', text: 'Total savings €2.00' },
  {
    name: 'an order total and an amount due today that differ on one line',
    text: 'Order total 8.00 USD, due today 80.00 USD',
  },
  { name: 'no text', text: '' },
])('#findPageTotal finds no total for $name', (row) => {
  expect(findPageTotal(row.text)).toBeNull();
});
