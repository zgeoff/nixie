import { expect, test } from 'bun:test';
import { formatThreadState } from './format-thread-state.ts';

test.each([
  ['idle', null],
  ['active', 'Working'],
  ['waiting', 'Waiting'],
  ['finished', 'Finished'],
  ['failed', 'Failed'],
  ['stopped', 'Stopped'],
] as const)('it says how a thread stands when it is %s', (state, words) => {
  expect(formatThreadState(state, false)).toBe(words);
});

test('it says that a waiting check waits for your approval when it asks for it', () => {
  expect(formatThreadState('waiting', true)).toBe('Waiting for approval');
});
