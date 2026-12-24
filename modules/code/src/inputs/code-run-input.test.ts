import { expect, test } from 'bun:test';
import { codeRunInput } from './code-run-input.ts';

test('it takes an input with no files', () => {
  expect(codeRunInput.parse({ language: 'bash', program: 'echo 1' })).toStrictEqual({
    language: 'bash',
    program: 'echo 1',
  });
});

test('it refuses null files, which the schema the model reads does not offer', () => {
  expect(
    codeRunInput.safeParse({ language: 'bash', program: 'echo 1', files: null }),
  ).toMatchObject({
    success: false,
    error: {
      issues: [
        { path: ['files'], message: 'set files to a list of up to 50 { path, fileID } entries' },
      ],
    },
  });
});

test.each([
  {
    name: 'an empty segment',
    path: 'a//b',
    issue: 'has a part that is empty or only dots',
  },
  { name: 'a leading slash', path: '/a', issue: 'has a part that is empty or only dots' },
  {
    name: 'a dot segment',
    path: 'a/./b',
    issue: 'has a part that is empty or only dots',
  },
  {
    name: 'a dotdot segment',
    path: '../a',
    issue: 'has a part that is empty or only dots',
  },
  {
    name: 'a folder out/',
    path: 'out/a.csv',
    issue: 'is under out/, which holds the files the program writes',
  },
  {
    name: 'the name out',
    path: 'out',
    issue: 'is under out/, which holds the files the program writes',
  },
  {
    name: 'a space',
    path: 'my file.csv',
    issue: 'must be at most 200 letters, digits, dots, underscores, hyphens and slashes',
  },
  {
    name: 'more than 200 characters',
    path: 'a'.repeat(201),
    issue: 'must be at most 200 letters, digits, dots, underscores, hyphens and slashes',
  },
])('it refuses a path with $name', (row) => {
  const issues = codeRunInput.safeParse({
    language: 'python',
    program: 'x',
    files: [{ path: row.path, fileID: 'f8k2m' }],
  });

  expect(issues.error?.issues.map((issue) => issue.message)).toStrictEqual([row.issue]);
});

test('it refuses the same path twice', () => {
  const issues = codeRunInput.safeParse({
    language: 'python',
    program: 'x',
    files: [
      { path: 'a.csv', fileID: 'f1' },
      { path: 'a.csv', fileID: 'f2' },
    ],
  });

  expect(issues.error?.issues).toMatchObject([
    { path: ['files', 1, 'path'], message: 'is the path of an earlier file' },
  ]);
});

test('it refuses a path that is a folder of another', () => {
  const issues = codeRunInput.safeParse({
    language: 'python',
    program: 'x',
    files: [
      { path: 'a', fileID: 'f1' },
      { path: 'a/b', fileID: 'f2' },
    ],
  });

  expect(issues.error?.issues).toMatchObject([
    { path: ['files', 0, 'path'], message: 'is a folder of another file' },
  ]);
});

test('it refuses an input with an extra key, and names it', () => {
  const issues = codeRunInput.safeParse({ language: 'python', program: 'x', network: true });

  expect(issues.error?.issues.map((issue) => issue.message)).toStrictEqual([
    'leave out network: send only language, program and files',
  ]);
});

test('it refuses a language it does not run', () => {
  const issues = codeRunInput.safeParse({ language: 'ruby', program: 'puts 1' });

  expect(issues.error?.issues.map((issue) => issue.message)).toStrictEqual([
    'set language to python, javascript, typescript or bash',
  ]);
});

test('it refuses an empty program', () => {
  const issues = codeRunInput.safeParse({ language: 'bash', program: '' });

  expect(issues.error?.issues.map((issue) => issue.message)).toStrictEqual([
    'set program to the code, up to 100,000 characters',
  ]);
});
