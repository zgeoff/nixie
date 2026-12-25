import { expect, test } from 'bun:test';
import { UnreadableEventError } from '@heynixie/kernel';
import { parseSentClear } from './parse-sent-clear.ts';

test('it reads the file that was sent, and drops a field it does not know', () => {
  expect(parseSentClear('code.file-sent', { file: 'file-1', stale: true })).toStrictEqual({
    file: 'file-1',
  });
});

test.each([
  [{}, 'file'],
  [{ file: 4 }, 'file'],
  [null, 'content'],
])('it refuses %o, and names the field', (clear, field) => {
  expect(() => parseSentClear('code.file-sent', clear)).toThrowWithMessage(
    UnreadableEventError,
    `code.file-sent has no usable ${field}`,
  );
});
