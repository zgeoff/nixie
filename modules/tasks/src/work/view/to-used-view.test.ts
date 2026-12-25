import { expect, test } from 'bun:test';
import { toUsedView } from './to-used-view.ts';

test.each([
  {
    title: 'the sum of a run whose requests all have a price',
    cost: 1.5,
    unpriced: 0,
    dollars: 1.5,
  },
  { title: 'no dollars for a run on a free model', cost: 0, unpriced: 0, dollars: 0 },
  {
    title: 'what nixie knows of a run with one unknown price',
    cost: 1.5,
    unpriced: 1,
    dollars: 1.5,
  },
  { title: 'an unknown cost while no request has a price', cost: 0, unpriced: 2, dollars: null },
])('it gives $title', (row) => {
  const used = toUsedView({ used_turns: 3, used_dollars: row.cost, unpriced: row.unpriced });

  expect(used).toStrictEqual({ turns: 3, dollars: row.dollars, unpriced: row.unpriced });
});
