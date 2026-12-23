import { expect, test } from 'bun:test';
import { UnreadableEventError } from '@heynixie/kernel';
import { parseOpenedClear } from './parse-opened-clear.ts';

test('it reads the thread, and drops a field it does not know', () => {
  expect(parseOpenedClear({ threadID: 'potting', stale: true })).toStrictEqual({
    threadID: 'potting',
  });
});

test.each([
  [{}, 'threadID'],
  [{ threadID: 7 }, 'threadID'],
])('it refuses %o, and names the kind and the field', (stored, field) => {
  expect(() => parseOpenedClear(stored)).toThrowWithMessage(
    UnreadableEventError,
    `files.opened has no usable ${field}`,
  );
});
