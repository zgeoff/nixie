import { expect, test } from 'bun:test';
import { pickTotalProblem } from './pick-total-problem.ts';

test.each([
  ['files that reach 10 MiB exactly', [10_485_000, 760], null],
  [
    'files one byte past 10 MiB',
    [10_485_000, 761],
    'the files are past the 10485760-byte limit in all',
  ],
  [
    'eleven files of 1 MB',
    Array.from({ length: 11 }, () => 1_000_000),
    'the files are past the 10485760-byte limit in all',
  ],
])('#pickTotalProblem gives the problem of %s', (_case, byteLengths, problem) => {
  expect(pickTotalProblem(byteLengths)).toStrictEqual(problem);
});
