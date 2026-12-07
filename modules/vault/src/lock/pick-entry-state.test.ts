import { expect, test } from 'bun:test';
import { pickEntryState } from './pick-entry-state';

test('it picks not_found for no entry', () => {
  expect(pickEntryState(undefined)).toBe('not_found');
});

test.each([
  { state: 'ready', is_locked: 1, picked: 'locked' },
  { state: 'ready', is_locked: 0, picked: 'not_locked' },
  { state: 'forgotten', is_locked: 1, picked: 'forgotten' },
  { state: 'forgotten', is_locked: 0, picked: 'forgotten' },
] as const)('it picks $picked for a $state entry with is_locked $is_locked', (row) => {
  expect(pickEntryState({ state: row.state, is_locked: row.is_locked })).toBe(row.picked);
});
