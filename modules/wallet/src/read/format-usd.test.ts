import { expect, test } from 'bun:test';
import { formatAmount, formatUSD } from './format-usd';

test('#formatUSD writes US dollars to the cent', () => {
  expect(formatUSD(65_000_000)).toBe('65.00 USD');
});

test.each([
  [8_000_000, 'EUR', '8.00 EUR'],
  [1_234_000, 'KWD', '1.234 KWD'],
  [800_000_000, 'JPY', '800 JPY'],
  [5_005_000, 'ZZZ', '5.01 ZZZ'],
])(
  '#formatAmount writes %i micros of %s at the decimals the currency has',
  (micros, currency, text) => {
    expect(formatAmount(micros, currency)).toBe(text);
  },
);
