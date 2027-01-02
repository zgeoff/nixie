import { expect, test } from 'bun:test';
import { pickActionTone } from './pick-action-tone.ts';

test.each([
  ['asked', 'pink'],
  ['preparing', 'sky'],
  ['done', 'plain'],
  ['withdrawn', 'plain'],
  ['failed', 'yellow'],
  ['denied', 'yellow'],
  ['refused', 'yellow'],
] as const)('it marks an action that ended as %s %s', (result, tone) => {
  expect(pickActionTone({ result, sends: [] })).toBe(tone);
});

test.each([
  ['pending', 'sky'],
  ['done', 'plain'],
  ['unknown', 'yellow'],
  ['failed', 'yellow'],
  ['abandoned', 'yellow'],
] as const)('it marks a send whose outcome is %s %s', (outcome, tone) => {
  const sends = [{ sendID: 'send-1', outcome }];

  expect(pickActionTone({ result: 'sent', sends })).toBe(tone);
});
