import { expect, test } from 'bun:test';
import { BED, GATE } from '../test-utils/constants.ts';
import { hasUrgentBrought } from './has-urgent-brought.ts';
import { markItems } from './mark-items.ts';

test.each([
  {
    title: 'an urgent item that the notice brought',
    items: [BED, GATE],
    known: [],
    expected: true,
  },
  { title: 'an urgent item that was told before', items: [GATE], known: [GATE], expected: false },
  { title: 'no urgent item any more', items: [BED], known: [], expected: false },
])('it answers $expected for $title', (row) => {
  const covers = markItems([BED, GATE], markItems(row.known, []));

  expect(hasUrgentBrought(row.items, covers)).toBe(row.expected);
});
