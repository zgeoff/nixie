import { expect, test } from 'bun:test';
import { parseFirstLine } from './parse-first-line.ts';

test('it reads the JSON of the first line and leaves the lines below out', () => {
  const parsed = parseFirstLine('{"after":null}\nThe text from outside');

  expect(parsed).toStrictEqual({ after: null });
});

test('it returns null for a line that is no JSON', () => {
  const parsed = parseFirstLine('refused: name at most one of query and topic');

  expect(parsed).toBeNull();
});
