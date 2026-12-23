import { expect, test } from 'bun:test';
import { parseSharedLock } from './parse-shared-lock.ts';

test('it reads a stored lock and leaves out what it does not know', () => {
  const lock = {
    sessionID: 'session-1',
    lockNumber: 2,
    isLocked: false,
    afterMinutes: 5,
    deadlineAtMs: null,
  };

  expect(parseSharedLock(JSON.stringify({ ...lock, colour: 'green' }))).toStrictEqual(lock);
});

test.each([
  ['nothing', null],
  ['broken JSON', '{'],
  ['no object', '7'],
  ['a missing field', '{"sessionID":"session-1","lockNumber":2,"isLocked":false,"afterMinutes":5}'],
  [
    'a wrong field',
    '{"sessionID":"session-1","lockNumber":"2","isLocked":false,"afterMinutes":5,"deadlineAtMs":1}',
  ],
])('it reads none from %s', (_name, text) => {
  expect(parseSharedLock(text)).toBeNull();
});
