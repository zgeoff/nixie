import { expect, test } from 'bun:test';
import { UnreadableEventError } from '@heynixie/kernel';
import { parseRunClear } from './parse-run-clear.ts';

test.each([['code.ran'], ['code.run-imported']])(
  'it reads the files of %s, and drops a field it does not know',
  (kind) => {
    expect(parseRunClear(kind, { files: ['file-1'], stale: true })).toStrictEqual({
      files: ['file-1'],
    });
  },
);

test('it reads no files from an older run that lists none', () => {
  expect(parseRunClear('code.ran', { scope: 'conversation' })).toStrictEqual({ files: [] });
});

test('it reads the files of a run whatever its scope holds', () => {
  expect(parseRunClear('code.ran', { files: ['file-1'], scope: 42 })).toStrictEqual({
    files: ['file-1'],
  });
});

test.each([
  ['code.ran', {}, 'files'],
  ['code.ran', { scope: 42 }, 'files'],
  ['code.ran', { files: null }, 'files'],
  ['code.ran', { files: ['file-1', 4] }, 'files.1'],
  ['code.run-imported', { files: 'file-1' }, 'files'],
  ['code.run-imported', null, 'content'],
])('it refuses %s with %o, and names the field', (kind, clear, field) => {
  expect(() => parseRunClear(kind, clear)).toThrowWithMessage(
    UnreadableEventError,
    `${kind} has no usable ${field}`,
  );
});
