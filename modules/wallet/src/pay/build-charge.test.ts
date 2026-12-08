import { expect, test } from 'bun:test';
import { buildCharge } from './build-charge';

test('#buildCharge charges a page in dollars what it says, with no margin', () => {
  expect(buildCharge('8.00', 'USD', null, 0.03)).toStrictEqual({
    amountMicros: 8_000_000,
    chargedMicros: 8_000_000,
    rate: null,
  });
});

test('#buildCharge converts at the rate and adds the margin', () => {
  const charge = buildCharge('8.00', 'EUR', { rate: 1.09, date: '2026-12-04' }, 0.03);

  expect(charge).toStrictEqual({
    amountMicros: 8_000_000,
    chargedMicros: 8_981_600,
    rate: '1.09 on 2026-12-04',
  });
});

test('#buildCharge has no charge in dollars for another currency with no rate', () => {
  expect(buildCharge('8.00', 'EUR', null, 0.03)).toStrictEqual({
    amountMicros: 8_000_000,
    chargedMicros: null,
    rate: null,
  });
});

test('#buildCharge rounds the converted amount up to a micro', () => {
  const charge = buildCharge('0.01', 'EUR', { rate: 1.0000001, date: '2026-12-04' }, 0);

  expect(charge.chargedMicros).toBe(10_001);
});
