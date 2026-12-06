import { expect, test } from 'bun:test';
import { codeRunInput, collectCodeRunInput } from './code-run-input';

test('it takes an input with no files and no skills', () => {
  expect(collectCodeRunInput({ language: 'bash', program: 'echo 1' })).toStrictEqual({
    kind: 'ok',
    input: { language: 'bash', program: 'echo 1', files: [], skills: [] },
  });
});

test.each([
  { name: 'an empty segment', path: 'a//b' },
  { name: 'a leading slash', path: '/a' },
  { name: 'a dot segment', path: 'a/./b' },
  { name: 'a dotdot segment', path: '../a' },
  { name: 'a folder out/', path: 'out/a.csv' },
  { name: 'the name out', path: 'out' },
])('it refuses a path with $name', (row) => {
  const parsed = collectCodeRunInput({
    language: 'python',
    program: 'x',
    files: [{ path: row.path, file: 'f8k2m4q9za' }],
  });

  expect(parsed.kind).toBe('refused');
});

test('it refuses the same path twice', () => {
  const parsed = collectCodeRunInput({
    language: 'python',
    program: 'x',
    files: [
      { path: 'a.csv', file: 'f1' },
      { path: 'a.csv', page: 'p1' },
    ],
  });

  expect(parsed.kind).toBe('refused');
});

test('it refuses a path that is a folder of another', () => {
  const parsed = collectCodeRunInput({
    language: 'python',
    program: 'x',
    files: [
      { path: 'a', file: 'f1' },
      { path: 'a/b', file: 'f2' },
    ],
  });

  expect(parsed.kind).toBe('refused');
});

test.each([
  { name: 'a space', path: 'my file.csv' },
  { name: 'more than 200 characters', path: 'a'.repeat(201) },
])('it refuses in its schema a path with $name', (row) => {
  const parsed = codeRunInput.safeParse({
    language: 'python',
    program: 'x',
    files: [{ path: row.path, file: 'f8k2m4q9za' }],
  });

  expect(parsed.success).toBeFalse();
});

test('it refuses in its schema a skill named twice', () => {
  const parsed = codeRunInput.safeParse({
    language: 'python',
    program: 'x',
    skills: ['pdf-forms', 'pdf-forms'],
  });

  expect(parsed.success).toBeFalse();
});

test('it refuses in its schema an input with an extra key', () => {
  const parsed = codeRunInput.safeParse({ language: 'python', program: 'x', network: true });

  expect(parsed.success).toBeFalse();
});
