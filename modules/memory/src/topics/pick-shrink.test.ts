import { expect, test } from 'bun:test';
import { buildMockLabelRows } from '../test-utils/build-mock-label-rows.ts';
import { collectTopicRows } from './collect-topic-rows.ts';
import { pickShrink } from './pick-shrink.ts';

function setupTest() {
  const food = buildMockLabelRows('Food', 5);
  const library = buildMockLabelRows('Places/Library', 2);
  const market = buildMockLabelRows('Places/Market', 1);

  return { rows: collectTopicRows([...food, ...library, ...market]) };
}

test('it folds the open sub-topic with the most items first', () => {
  const ctx = setupTest();

  const states = ctx.rows.map((row) => ({
    row,
    isFolded: false,
    isDropped: false,
    foldedSubs: [],
  }));

  expect(pickShrink(states)).toMatchObject({
    index: 1,
    state: { foldedSubs: ['Library'], isFolded: false },
  });
});

test('it folds the biggest topic once every sub-topic is folded', () => {
  const ctx = setupTest();

  const states = ctx.rows.map((row) => ({
    row,
    isFolded: false,
    isDropped: false,
    foldedSubs: ['Library', 'Market'],
  }));

  expect(pickShrink(states)).toMatchObject({
    index: 0,
    state: { isFolded: true, isDropped: false },
  });
});

test('it drops the smallest topic when nothing is left to fold', () => {
  const ctx = setupTest();
  const states = ctx.rows.map((row) => ({ row, isFolded: true, isDropped: false, foldedSubs: [] }));

  expect(pickShrink(states)).toMatchObject({ index: 1, state: { isDropped: true } });
});

test('it returns null when nothing is left to cut', () => {
  expect(pickShrink([])).toBeNull();
});
