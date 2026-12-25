import { expect, test } from 'bun:test';
import { buildMockActionRecord } from '../../../system/test-utils/build-mock-action-record.ts';
import { formatToolOutcome } from './format-tool-outcome.ts';

test.each([
  [null, 'garden_water → running'],
  ['invalid', 'garden_water → refused its input'],
  ['gated', 'garden_water → did not run'],
  ['interrupted', 'garden_water → stopped'],
  ['unknown', 'garden_water → may or may not have run'],
] as const)('it words a tool that began no action and ended as %p', (outcome, expected) => {
  const tool = { name: 'garden_water', outcome, actionID: null, record: null };

  expect(formatToolOutcome(tool)).toBe(expected);
});

test('it says how a tool ended since its turn, such as once you answered its card', () => {
  const record = buildMockActionRecord({
    summary: { sentence: 'Water the beans', fields: [] },
    result: 'done',
  });

  const tool = { name: 'garden_water', outcome: 'asked', actionID: record.id, record } as const;

  expect(formatToolOutcome(tool)).toBe('Water the beans → done');
});
