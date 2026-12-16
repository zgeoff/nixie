import { expect, test } from 'bun:test';
import { pickLintCodes } from './pick-lint-codes.ts';

test('it returns each rule code that fired, once and sorted', () => {
  const output = JSON.stringify({
    diagnostics: [
      { code: 'zgeoff(import-zones)' },
      { code: 'eslint(no-restricted-properties)' },
      { code: 'zgeoff(import-zones)' },
    ],
  });

  expect(pickLintCodes(1, output)).toStrictEqual([
    'eslint(no-restricted-properties)',
    'zgeoff(import-zones)',
  ]);
});

test('it returns no codes for a clean run', () => {
  expect(pickLintCodes(0, '{ "diagnostics": [] }')).toStrictEqual([]);
});

test('it reports a failed run that printed no diagnostics, such as one that found no files', () => {
  expect(pickLintCodes(1, '{ "diagnostics": [] }')).toStrictEqual([
    'oxlint exited 1 with no diagnostics',
  ]);
});

test('it reports a failed run whose output is not JSON, such as a no-files notice', () => {
  expect(pickLintCodes(1, 'No files found to lint\n{ "diagnostics": [] }')).toStrictEqual([
    'oxlint exited 1 with no diagnostics',
  ]);
});
