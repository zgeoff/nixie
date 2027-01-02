import { expect, test } from 'bun:test';
import { formatChoicePrice } from './format-choice-price.ts';
import { buildMockModel } from './test-utils/build-mock-model.ts';

test.each([
  { rates: [], price: '$2 in and $10 out per million tokens' },
  {
    rates: [
      { unit: 'minute', dollars: 0.05 },
      { unit: 'picture', dollars: null },
    ],
    price: '$0.05 per minute · Unknown price per picture',
  },
])('it prices a choice at $price', (row) => {
  const choice = { name: 'Field', purpose: 'conversation', model: 'pear-1', rates: row.rates };

  expect(formatChoicePrice(choice, [buildMockModel()])).toBe(row.price);
});
