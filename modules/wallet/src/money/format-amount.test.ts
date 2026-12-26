import { expect, test } from 'bun:test';
import { formatAmount } from './format-amount.ts';

test.each([
  [8_000_000, 'EUR', '8.00 EUR'],
  [1_234_000, 'KWD', '1.234 KWD'],
  [800_000_000, 'JPY', '800 JPY'],
  [8_981_600, 'USD', '8.98 USD'],
  [8_000_000, 'ZZZZ', '8.00 ZZZZ'],
])('it shows %p millionths of %s as %s', (micros, currency, expected) => {
  expect(formatAmount(micros, currency)).toBe(expected);
});
