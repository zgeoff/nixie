import { expect, test } from 'bun:test';
import { findPageTotal } from './find-page-total.ts';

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
  { text: 'Total 8.00 USD (2 items)', expected: '8.00 USD' },
  { text: '8.00 USD\nDue today', expected: '8.00 USD' },
  { text: 'Tax €1.00\nTotal\n€8.00', expected: '8.00 EUR' },
  { text: 'Total $8.00', expected: '8.00 $' },
  { text: 'Total $1,234.50', expected: '1234.50 $' },
  { text: 'Total $8.00 CAD', expected: '8.00 CAD' },
  { text: 'Total EUR 8.00 AUDIT', expected: '8.00 EUR' },
  { text: 'Total US$8.00', expected: '8.00 USD' },
  { text: 'TOTAL 8.00 €', expected: '8.00 EUR' },
  { text: 'TOTAL\n8.00 €', expected: '8.00 EUR' },
  { text: 'Total - €8.00', expected: '8.00 EUR' },
  { text: 'Total (2-5 days) €8.00', expected: '8.00 EUR' },
])('#findPageTotal reads $expected from the text', (row) => {
  expect(findPageTotal(row.text)).toBe(row.expected);
});

test.each([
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
  {
    name: 'a lower total before a higher amount that precedes its label',
    text: 'Order total 8.00 USD, 80.00 USD due today',
  },
  { name: 'a total and another amount on one line', text: 'Total €8.00 of €800' },
  {
    name: 'a higher amount with no currency before its label',
    text: 'Order total 8.00 USD, 80.00 due today',
  },
  {
    name: 'a higher amount on its own line before a bare label',
    text: 'Order total 8.00 USD\n80.00 USD\ndue today',
  },
  {
    name: 'a higher amount before its label on the next line',
    text: 'Order total 8.00 USD\n80.00 USD due today',
  },
  { name: 'a refund', text: 'Total\n-€5.00' },
  { name: 'a refund with its minus after the symbol', text: 'Total €-5.00' },
  { name: 'a refund with its minus before the number', text: 'Total −5.00 €' },
  { name: 'no text', text: '' },
])('#findPageTotal finds no total for $name', (row) => {
  expect(findPageTotal(row.text)).toBeNull();
});
