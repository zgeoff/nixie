import { expect, test } from 'bun:test';
import { formatRebuild } from './format-rebuild';

test('it says that the session was rebuilt from the log, and why', () => {
  expect(formatRebuild({ reason: 'lost', sequence: 21 })).toBe(
    'session rebuilt from the log · the earlier session could not be resumed',
  );
});

test('it says only that the session was rebuilt when no reason is known', () => {
  expect(formatRebuild({ reason: null, sequence: 21 })).toBe('session rebuilt from the log');
});
