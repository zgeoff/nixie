import { expect, test } from 'bun:test';
import { describeToolOutcome } from './describe-tool-outcome.ts';

test.each([
  [null, 'running'],
  ['invalid', 'refused its input'],
  ['gated', 'did not run'],
  ['interrupted', 'stopped'],
  ['unknown', 'may or may not have run'],
  ['over-limit', 'over its limit, so it did not run'],
  ['wilted', 'wilted'],
])('it words the outcome %p', (outcome, expected) => {
  expect(describeToolOutcome(outcome)).toBe(expected);
});
