import { expect, test } from 'bun:test';
import { pickOffers } from './pick-offers.ts';

test('#pickOffers keeps only the methods whose kind the checkout accepts', () => {
  const card = { id: 'card-1', kind: 'card', label: 'Card ending 4242' };
  const credit = { id: 'credit-1', kind: 'store-credit', label: 'Store credit' };

  expect(pickOffers([card, credit], ['store-credit'])).toStrictEqual([credit]);
});

test('#pickOffers offers nothing when source and checkout share no kind', () => {
  expect(
    pickOffers([{ id: 'card-1', kind: 'card', label: 'Card ending 4242' }], ['store-credit']),
  ).toStrictEqual([]);
});
