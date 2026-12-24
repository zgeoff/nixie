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
    issue: 'the path a//b has an empty, "." or ".." segment',
  },
  { name: 'a leading slash', path: '/a', issue: 'the path /a has an empty, "." or ".." segment' },
  {
    name: 'a dot segment',
    path: 'a/./b',
    issue: 'the path a/./b has an empty, "." or ".." segment',
  },
  {
    name: 'a dotdot segment',
    path: '../a',
    issue: 'the path ../a has an empty, "." or ".." segment',
  },
  {
    name: 'a folder out/',
    path: 'out/a.csv',
    issue: 'the path out/a.csv is under out/, which holds the files the program writes',
  },
  {
    name: 'the name out',
    path: 'out',
    issue: 'the path out is under out/, which holds the files the program writes',
  },
  {
    name: 'a space',
    path: 'my file.csv',
    issue: 'write the path my file.csv in at most 200 letters, digits, ".", "_", "-" and "/"',
  },
  {
    name: 'more than 200 characters',
    path: 'a'.repeat(201),
    issue: `write the path ${'a'.repeat(40)} in at most 200 letters, digits, ".", "_", "-" and "/"`,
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

  expect(issues.error?.issues.map((issue) => issue.message)).toStrictEqual([
    'a path is listed twice',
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

  expect(issues.error?.issues.map((issue) => issue.message)).toStrictEqual([
    'the path a is both a file and a folder',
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
