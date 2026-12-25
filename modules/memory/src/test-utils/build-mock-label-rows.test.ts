import { expect, test } from 'bun:test';
import { buildMockLabelRow } from './build-mock-label-row.ts';
import { buildMockLabelRows } from './build-mock-label-rows.ts';

test('it builds the items of a topic, each with an ID and a gist of its own', () => {
  expect(buildMockLabelRows('Food', 2)).toStrictEqual([
    buildMockLabelRow({ itemID: 'Food-0', shortID: 'mem_0', gist: 'note 0', topic: 'Food' }),
    buildMockLabelRow({ itemID: 'Food-1', shortID: 'mem_1', gist: 'note 1', topic: 'Food' }),
  ]);
});
