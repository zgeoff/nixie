import { expect, test } from 'bun:test';
import { formatTurnActivity } from './format-turn-activity.ts';

test.each([
  [{ turnID: 'turn-1', text: '', calls: [] }, 'Thinking…'],
  [{ turnID: 'turn-1', text: 'Your', calls: [] }, 'Writing…'],
  [
    { turnID: 'turn-1', text: '', calls: [{ name: 'garden_recall', outcome: null }] },
    'Using garden_recall…',
  ],
  [
    { turnID: 'turn-1', text: 'So', calls: [{ name: 'garden_recall', outcome: 'done' }] },
    'Writing…',
  ],
] as const)('it describes a running turn as %o', (turn, expected) => {
  expect(formatTurnActivity(turn)).toBe(expected);
});

test('it says nothing while no turn runs', () => {
  expect(formatTurnActivity(null)).toBeNull();
});
