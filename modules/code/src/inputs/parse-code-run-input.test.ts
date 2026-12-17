import { expect, test } from 'bun:test';
import { parseCodeRunInput } from './parse-code-run-input.ts';

test('it takes an input with no files', () => {
  expect(parseCodeRunInput({ language: 'bash', program: 'echo 1' })).toStrictEqual({
    kind: 'valid',
    input: { language: 'bash', program: 'echo 1', files: [] },
  });
});

test.each([
  { name: 'an empty segment', path: 'a//b' },
  { name: 'a leading slash', path: '/a' },
  { name: 'a dot segment', path: 'a/./b' },
  { name: 'a dotdot segment', path: '../a' },
  { name: 'a folder out/', path: 'out/a.csv' },
  { name: 'the name out', path: 'out' },
  { name: 'a space', path: 'my file.csv' },
  { name: 'more than 200 characters', path: 'a'.repeat(201) },
])('it refuses a path with $name', (row) => {
  const parsed = parseCodeRunInput({
    language: 'python',
    program: 'x',
    files: [{ path: row.path, file: 'f8k2m4q9za' }],
  });

  expect(parsed.kind).toBe('invalid');
});

test('it refuses the same path twice', () => {
  const parsed = parseCodeRunInput({
    language: 'python',
    program: 'x',
    files: [
      { path: 'a.csv', file: 'f1' },
      { path: 'a.csv', file: 'f2' },
    ],
  });

  expect(parsed).toStrictEqual({ kind: 'invalid', issue: 'a path is listed twice' });
});

test('it refuses a path that is a folder of another', () => {
  const parsed = parseCodeRunInput({
    language: 'python',
    program: 'x',
    files: [
      { path: 'a', file: 'f1' },
      { path: 'a/b', file: 'f2' },
    ],
  });

  expect(parsed).toStrictEqual({
    kind: 'invalid',
    issue: 'the path a is both a file and a folder',
  });
});

test('it refuses an input with an extra key', () => {
  const parsed = parseCodeRunInput({ language: 'python', program: 'x', network: true });

  expect(parsed.kind).toBe('invalid');
});

test('it refuses a language it does not run', () => {
  const parsed = parseCodeRunInput({ language: 'ruby', program: 'puts 1' });

  expect(parsed.kind).toBe('invalid');
});
