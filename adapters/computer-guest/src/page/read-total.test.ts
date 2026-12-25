import { expect, test } from 'bun:test';
import { pickTotalIndex } from './read-total.ts';

test('#pickTotalIndex picks the amount whose own label is nearest', () => {
  const table = 'Item €8.00\nSubtotal €8.00\nTotal €8.00';

  expect(
    pickTotalIndex(
      [
        ['€8.00', 'Item €8.00', table],
        ['€8.00', 'Subtotal €8.00', table],
        ['€8.00', 'Total €8.00', table],
      ],
      '8.00 EUR',
    ),
  ).toBe(2);
});

test('#pickTotalIndex picks none when no text around an amount reads as the total', () => {
  expect(pickTotalIndex([['€7.00', 'Total €7.00']], '8.00 EUR')).toBeNull();
});
