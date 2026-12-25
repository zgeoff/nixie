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

  expect(formatToolOutcome(tool, false)).toBe(expected);
});

test('it says how a tool ended since its turn, such as once you answered its card', () => {
  const record = buildMockActionRecord({
    summary: { sentence: 'Water the beans', fields: [] },
    result: 'done',
  });

  const tool = { name: 'garden_water', outcome: 'asked', actionID: record.id, record } as const;

  expect(formatToolOutcome(tool, false)).toBe('Water the beans → done');
});

test('it says that you stopped a mail that still waits in its queue', () => {
  const record = buildMockActionRecord({
    summary: { sentence: 'Mail the seed list', fields: [] },
    result: 'sending',
    sends: [{ sendID: 'send-1', outcome: 'pending', state: 'queued', sources: [] }],
  });

  const tool = { name: 'post_mail', outcome: 'sending', actionID: record.id, record } as const;

  expect(formatToolOutcome(tool, true)).toBe(
    'Mail the seed list → stopped by you, unless it had already begun',
  );
});
