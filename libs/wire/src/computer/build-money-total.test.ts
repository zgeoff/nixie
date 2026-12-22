import { expect, test } from 'bun:test';
import {
  buildMoneyTotal,
  collectSameMarkCurrencies,
  isSameMoney,
  parseMoneyTotal,
} from './build-money-total';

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

test.each([
  { total: '8.00 EUR', value: '8', currency: 'EUR', expected: true },
  { total: '8.00 EUR', value: '8.00', currency: 'EUR', expected: true },
  { total: '8.01 EUR', value: '8.00', currency: 'EUR', expected: false },
  { total: '8.00 USD', value: '8.00', currency: 'EUR', expected: false },
  { total: '8.00 EUR', value: '8.001', currency: 'EUR', expected: false },
  { total: '8.00 $', value: '8.00', currency: 'USD', expected: true },
  { total: '8.00 $', value: '8.00', currency: 'CAD', expected: true },
  { total: '8.00 $', value: '8.01', currency: 'USD', expected: false },
  { total: '8.00 $', value: '8.00', currency: 'EUR', expected: false },
  { total: '800.00 $', value: '800', currency: 'CLP', expected: true },
  { total: '800.00 $', value: '801', currency: 'CLP', expected: false },
])('#isSameMoney compares $total with $value $currency as $expected', (row) => {
  expect(isSameMoney(row.total, { value: row.value, currency: row.currency })).toBe(row.expected);
});

test('#collectSameMarkCurrencies lists every currency whose symbol is a bare dollar for one of them', () => {
  expect(collectSameMarkCurrencies('CAD')).toIncludeAllMembers(['USD', 'CAD', 'AUD', 'CLP']);
});

test('#collectSameMarkCurrencies lists a currency with its own symbol alone', () => {
  expect(collectSameMarkCurrencies('EUR')).toStrictEqual(['EUR']);
});
