import { expect, test } from 'bun:test';
import { buildMarket, buildStall } from './build-market.ts';

test('#buildStall names an operation for each word, under the stall', () => {
  const stall = buildStall({ name: 'stall', words: ['wave', 'bow'] });

  expect(Object.keys(stall.operations)).toStrictEqual(['stall.wave', 'stall.bow']);
});

test('#buildMarket brings nothing before a stall opens', () => {
  const market = buildMarket();

  expect(market.features?.()).toStrictEqual([]);
});
