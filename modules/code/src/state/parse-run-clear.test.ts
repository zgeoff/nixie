import { expect, test } from 'bun:test';
import { UnreadableEventError } from '@heynixie/kernel';
import { parseRunClear } from './parse-run-clear.ts';

test.each([['code.ran'], ['code.run-imported']])(
  'it reads the files and kept streams of %s, and drops a field it does not know',
  (kind) => {
    expect(
      parseRunClear(kind, { files: ['file-1'], streams: ['file-1'], stale: true }),
    ).toStrictEqual({
      files: ['file-1'],
      streams: ['file-1'],
    });
  },
);

test.each([
  ['code.ran', { streams: [] }, 'files'],
  ['code.ran', { files: [] }, 'streams'],
  ['code.ran', { scope: 'conversation', streams: [] }, 'files'],
  ['code.ran', { files: null, streams: [] }, 'files'],
  ['code.ran', { files: ['file-1', 4], streams: [] }, 'files.1'],
  ['code.run-imported', { files: 'file-1', streams: [] }, 'files'],
  ['code.run-imported', null, 'content'],
])('it refuses %s with %o, and names the field', (kind, clear, field) => {
  expect(() => parseRunClear(kind, clear)).toThrowWithMessage(
    UnreadableEventError,
    `${kind} has no usable ${field}`,
  );
});
