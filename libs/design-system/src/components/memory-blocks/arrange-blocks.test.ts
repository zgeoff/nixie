import { expect, test } from 'bun:test';
import { arrangeBlocks } from './arrange-blocks.ts';

test.each([
  ['keeps what fits on one row', { widths: [40, 40] }, { hiddenCount: 0, rows: [[0, 1]] }],
  [
    'starts an upper row for the rest',
    { widths: [60, 60, 20] },
    { hiddenCount: 0, rows: [[0], [1, 2]] },
  ],
  [
    'counts the space an upper row is set in',
    { widths: [100, 50, 40] },
    { hiddenCount: 1, rows: [[0], [1]] },
  ],
  [
    'leaves out what the last row has no space for',
    { widths: [90, 90, 90, 90] },
    { hiddenCount: 2, rows: [[0], [1]] },
  ],
  [
    'makes way for the block that says how many are left out',
    { moreWidth: 30, widths: [90, 40, 30, 90] },
    { hiddenCount: 2, rows: [[0], [1]] },
  ],
  [
    'makes way for the empty place',
    { roomWidth: 50, widths: [90, 40, 30] },
    { hiddenCount: 2, rows: [[0], []] },
  ],
  ['arranges nothing as no rows', { widths: [] }, { hiddenCount: 0, rows: [] }],
])('it %s', (_, changes, expected) => {
  const sizes = { availableWidth: 100, gap: 5, indent: 10, maxRows: 2, moreWidth: 0, roomWidth: 0 };

  expect(arrangeBlocks({ ...sizes, ...changes })).toStrictEqual(expected);
});
