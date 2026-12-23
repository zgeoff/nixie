import { expect, test } from 'bun:test';
import { parsePendingLock } from './parse-pending-lock.ts';

test('it reads a stored lock that waits for its answer', () => {
  const pending = { sessionID: 'session-1', clientActionID: 'press-1' };

  expect(parsePendingLock(JSON.stringify(pending))).toStrictEqual(pending);
});

test.each([
  ['nothing', null],
  ['broken JSON', '{'],
  ['a missing ID', '{"sessionID":"session-1"}'],
])('it reads none from %s', (_name, text) => {
  expect(parsePendingLock(text)).toBeNull();
});
