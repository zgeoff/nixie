import { expect, test } from 'bun:test';
import { isCardNumber } from './is-card-number.ts';

test.each([
  '4242424242424242',
  '4000 0000 0000 0002',
  '5555-5555-5555-4444',
  '378282246310005',
  ' 6011111111111117 ',
])('it takes %s', (text) => {
  expect(isCardNumber(text)).toBe(true);
});

test.each([
  ['a wrong digit', '4242424242424241'],
  ['words', 'hello'],
  ['11 digits', '42424242426'],
  ['20 digits', '42424242424242424242'],
  ['a letter among its digits', '4242x4242424242424'],
  ['nothing', ''],
])('it refuses %s', (_name, text) => {
  expect(isCardNumber(text)).toBe(false);
});
