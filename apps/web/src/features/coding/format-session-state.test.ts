import { expect, test } from 'bun:test';
import { formatSessionState } from './format-session-state.ts';

test.each([
  { how: 'started', state: 'waiting', text: 'Waiting for you' },
  { how: 'started', state: 'lost', text: 'Out of reach' },
  { how: 'started', state: 'failed', text: 'It did not start' },
  { how: 'joined', state: 'waiting', text: null },
] as const)('it says $text for a session that is $how and $state', (row) => {
  expect(formatSessionState({ ...row, isFollowed: true })).toBe(row.text);
});
