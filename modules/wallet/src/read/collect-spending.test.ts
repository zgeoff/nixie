import { expect, test } from 'bun:test';
import { collectSpending } from './collect-spending.ts';

test('it adds up each card and each shop, and counts the rest apart', () => {
  const spending = collectSpending(
    [
      { card_id: 'blue', charged_micros: 8_000_000, shop: 'tide.example' },
      { card_id: 'blue', charged_micros: 2_000_000, shop: 'moss.example' },
      { card_id: 'gone', charged_micros: 5_000_000, shop: 'moss.example' },
      { card_id: 'gone', charged_micros: 4_000_000, shop: 'moss.example' },
      { card_id: 'blue', charged_micros: null, shop: 'fern.example' },
    ],
    new Set(['blue', 'green']),
  );

  expect(spending).toStrictEqual({
    perCard: new Map([['blue', 10_000_000]]),
    forgottenMicros: 9_000_000,
    shops: [
      { shop: 'moss.example', chargedMicros: 11_000_000, purchases: 3 },
      { shop: 'tide.example', chargedMicros: 8_000_000, purchases: 1 },
    ],
    unpriced: 1,
  });
});
