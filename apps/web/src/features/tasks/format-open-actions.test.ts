import { expect, test } from 'bun:test';
import { formatOpenActions } from './format-open-actions.ts';
import { buildMockAction } from './test-utils/build-mock-action.ts';

test.each([
  [1, '1 action under way'],
  [2, '2 actions under way'],
])('it counts %p open actions that nothing splits', (count, text) => {
  expect(formatOpenActions(count, null)).toBe(text);
});

test('it says how many are queued and how many have begun', () => {
  const card = buildMockAction({ id: 'a-1', sentence: 'Dig a bed', result: 'asked' });

  expect(formatOpenActions(1, { queued: [card], begun: [] })).toBe('actions: 1 queued, 0 begun');
});
