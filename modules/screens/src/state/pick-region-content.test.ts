import { expect, test } from 'bun:test';
import { formatContents } from './format-contents.ts';
import { pickRegionContent } from './pick-region-content.ts';

function setupTest() {
  const placed = { instanceID: 'wdi-1', actionID: 'act-1' };

  // The contents of a region, from the ID and the end of each thing in it.
  const buildRow = (...things: readonly (readonly [string, number | null])[]) => {
    const contents = things.map((thing) => ({
      shownID: thing[0],
      instanceID: placed.instanceID,
      endsAtMs: thing[1],
      actionID: placed.actionID,
      seq: 1,
    }));

    return { contents: formatContents(contents) };
  };

  return { buildRow };
}

test('it walks back through each thing that a newer one covered as their time passes', () => {
  const ctx = setupTest();
  const row = ctx.buildRow(['third', 300], ['second', 500], ['first', null]);

  expect([
    pickRegionContent(row, 299)?.shownID,
    pickRegionContent(row, 300)?.shownID,
    pickRegionContent(row, 500)?.shownID,
  ]).toStrictEqual(['third', 'second', 'first']);
});

test('it passes over what ended while it was covered', () => {
  const ctx = setupTest();
  const row = ctx.buildRow(['third', 500], ['second', 300], ['first', null]);

  expect(pickRegionContent(row, 500)?.shownID).toBe('first');
});

test('it is blank once everything has ended, and for a region that got nothing', () => {
  const ctx = setupTest();
  const lapsed = pickRegionContent(ctx.buildRow(['only', 300]), 300);

  expect([lapsed, pickRegionContent(ctx.buildRow(), 0)]).toStrictEqual([null, null]);
});
