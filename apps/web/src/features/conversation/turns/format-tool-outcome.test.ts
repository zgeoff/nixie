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

test.each(['done', 'failed', 'rejected'] as const)(
  'it says that a tool whose card you answered since its turn ended as %p',
  (result) => {
    const record = buildMockActionRecord({
      summary: { sentence: 'Run a bash program', fields: [] },
      result,
    });

    const tool = { name: 'code_run', outcome: 'asked', actionID: record.id, record } as const;

    expect(formatToolOutcome(tool)).toBe(`Run a bash program → ${result}`);
  },
);

test('it never says that a card still waits before the record of its tool loads', () => {
  const tool = {
    name: 'code_run',
    outcome: 'asked',
    actionID: 'action-1',
    record: null,
  } as const;

  expect(formatToolOutcome(tool)).toBe('code_run → asked for your approval');
});
