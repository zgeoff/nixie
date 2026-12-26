import { expect, test } from 'bun:test';
import { buildCharge } from './build-charge.ts';

test('it charges a page in dollars what it says, with no margin', () => {
  expect(buildCharge('8.00', 'USD', null, 0.03)).toStrictEqual({
    amountMicros: 8_000_000,
    chargedMicros: 8_000_000,
    rate: null,
  });
});

test('it converts at the rate and adds the margin', () => {
  const rate = { dollars: '1.09', date: '2026-12-04' };

  expect(buildCharge('8.00', 'EUR', rate, 0.03)).toStrictEqual({
    amountMicros: 8_000_000,
    chargedMicros: 8_981_600,
    rate,
  });
});

test('it has no charge in dollars for another currency with no rate', () => {
  expect(buildCharge('8.00', 'EUR', null, 0.03)).toStrictEqual({
    amountMicros: 8_000_000,
    chargedMicros: null,
    rate: null,
  });
});

test('it rounds the converted amount up to a millionth', () => {
  const charge = buildCharge('0.01', 'EUR', { dollars: '1.0000001', date: '2026-12-04' }, 0);

  expect(charge.chargedMicros).toBe(10_001);
});
