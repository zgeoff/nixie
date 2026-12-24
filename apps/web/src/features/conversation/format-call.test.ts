import { expect, test } from 'bun:test';
import { formatCall } from './format-call.ts';

test.each([
  ['asked', 'garden_water: waits for your approval'],
  ['denied', 'garden_water: refused by a rule'],
  ['done', 'garden_water: done'],
  ['gated', 'garden_water: did not run'],
  ['sending', 'garden_water: send started, see Activity'],
  ['sent', 'garden_water: send started, see Activity'],
  ['unknown', 'garden_water: may or may not have run'],
  ['unseen', 'garden_water: ended while this page was away, see Activity'],
] as const)('it describes a %s call', (outcome, expected) => {
  expect(formatCall({ name: 'garden_water', outcome })).toBe(expected);
});
