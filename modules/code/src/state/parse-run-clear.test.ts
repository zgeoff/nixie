import { expect, test } from 'bun:test';
import { UnreadableEventError } from '@heynixie/kernel';
import { parseRunClear } from './parse-run-clear.ts';

test('it reads the files and kept streams of a run, and drops a field it does not know', () => {
  expect(parseRunClear({ files: ['file-1'], streams: ['file-1'], stale: true })).toStrictEqual({
    files: ['file-1'],
    streams: ['file-1'],
  });
});

test.each([
  [{ streams: [] }, 'files'],
  [{ files: [] }, 'streams'],
  [{ scope: 'conversation', streams: [] }, 'files'],
  [{ files: null, streams: [] }, 'files'],
  [{ files: ['file-1', 4], streams: [] }, 'files.1'],
  [{ files: 'file-1', streams: [] }, 'files'],
  [null, 'content'],
])('it refuses a run with %o, and names the field', (clear, field) => {
  expect(() => parseRunClear(clear)).toThrowWithMessage(
    UnreadableEventError,
    `code.ran has no usable ${field}`,
  );
});
