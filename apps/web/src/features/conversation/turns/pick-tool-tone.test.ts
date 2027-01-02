import { expect, test } from 'bun:test';
import { buildMockActionRecord } from '../../../system/test-utils/build-mock-action-record.ts';
import { pickToolTone } from './pick-tool-tone.ts';

test.each([
  ['done', 'plain'],
  ['sent', 'plain'],
  ['withdrawn', 'plain'],
  ['asked', 'pink'],
  [null, 'sky'],
  ['failed', 'yellow'],
  ['denied', 'yellow'],
  ['invalid', 'yellow'],
  ['interrupted', 'yellow'],
] as const)('it marks a tool that ended as %s %s', (outcome, tone) => {
  expect(pickToolTone({ outcome, record: null })).toBe(tone);
});

test('it goes by what the action became since the turn ended', () => {
  const record = buildMockActionRecord({ result: 'done' });

  expect(pickToolTone({ outcome: 'asked', record })).toBe('plain');
});
