import { expect, test } from 'bun:test';
import { buildMoneyTotal, parseMoneyTotal } from './build-money-total.ts';

test('#buildMoneyTotal joins the amount and the code', () => {
  expect(buildMoneyTotal('8,5', 'EUR')).toBe('8.50 EUR');
});

test('#buildMoneyTotal joins an amount in bare dollars with the dollar mark', () => {
  expect(buildMoneyTotal('1,234.5', '$')).toBe('1234.50 $');
});

test('#parseMoneyTotal takes a total apart', () => {
  expect(parseMoneyTotal('8.00 EUR')).toStrictEqual({ amount: '8.00', currency: 'EUR' });
});

test('#parseMoneyTotal takes a total in bare dollars apart', () => {
  expect(parseMoneyTotal('8.00 $')).toStrictEqual({ amount: '8.00', currency: '$' });
});

test('#parseMoneyTotal returns null for text that is no total', () => {
  expect(parseMoneyTotal('8 euros')).toBeNull();
});
