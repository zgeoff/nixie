import { expect, test } from 'bun:test';
import { z } from 'zod';
import type { CodeInputPorts } from '../types.ts';
import { buildCodeRunInput } from './code-run-input.ts';

function setupTest() {
  const ports: Required<CodeInputPorts> = {
    readNote: { subjectType: 'desk.note', read: () => Promise.resolve(null) },
    readPage: { subjectType: 'desk.page', read: () => Promise.resolve(null) },
    readSkill: () => Promise.resolve(null),
  };

  return { bare: buildCodeRunInput({}), whole: buildCodeRunInput(ports) };
}

test('it takes an input with no files', () => {
  expect(setupTest().bare.parse({ language: 'bash', program: 'echo 1' })).toStrictEqual({
    language: 'bash',
    program: 'echo 1',
  });
});

test('it refuses null files, which the schema the model reads does not offer', () => {
  expect(
    setupTest().bare.safeParse({ language: 'bash', program: 'echo 1', files: null }),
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
  const issues = setupTest().bare.safeParse({
    language: 'python',
    program: 'x',
    files: [{ path: row.path, fileID: 'f8k2m' }],
  });

  expect(issues.error?.issues.map((issue) => issue.message)).toStrictEqual([row.issue]);
});

test('it refuses the same path twice', () => {
  const issues = setupTest().bare.safeParse({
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
  const issues = setupTest().bare.safeParse({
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
  const issues = setupTest().bare.safeParse({ language: 'python', program: 'x', network: true });

  expect(issues.error?.issues.map((issue) => issue.message)).toStrictEqual([
    'leave out network: send only language, program and files',
  ]);
});

test('it refuses a language it does not run', () => {
  const issues = setupTest().bare.safeParse({ language: 'ruby', program: 'puts 1' });

  expect(issues.error?.issues.map((issue) => issue.message)).toStrictEqual([
    'set language to python, javascript, typescript or bash',
  ]);
});

test('it refuses an empty program', () => {
  const issues = setupTest().bare.safeParse({ language: 'bash', program: '' });

  expect(issues.error?.issues.map((issue) => issue.message)).toStrictEqual([
    'set program to the code, up to 100,000 characters',
  ]);
});

test('it takes a note, a page and skills once a feature lends them', () => {
  const input = {
    language: 'bash',
    program: 'x',
    files: [
      { path: 'a.csv', fileID: 'f1' },
      { path: 'plan.md', noteID: 'n1' },
      { path: 'frost.txt', pageID: 'p1' },
    ],
    skills: ['garden-charts', 'screens:widgets'],
  };

  expect(setupTest().whole.safeParse(input)).toMatchObject({ success: true, data: input });
});

test.each([
  ['a note', { files: [{ path: 'a.md', noteID: 'n1' }] }],
  ['a page', { files: [{ path: 'a.txt', pageID: 'p1' }] }],
  ['a skill', { skills: ['garden-charts'] }],
])('it refuses %s, and offers no field for it, where nothing lends one', (_name, extra) => {
  const ctx = setupTest();
  const parsed = ctx.bare.safeParse({ language: 'bash', program: 'x', ...extra });
  const schema = JSON.stringify(z.toJSONSchema(ctx.bare));

  expect({ success: parsed.success, named: /noteID|pageID|skill/u.test(schema) }).toStrictEqual({
    success: false,
    named: false,
  });
});

test.each([
  ['two sources', { path: 'a', fileID: 'f1', noteID: 'n1' }],
  ['no source', { path: 'a' }],
])('it refuses an entry with %s', (_name, entry) => {
  const parsed = setupTest().whole.safeParse({ language: 'bash', program: 'x', files: [entry] });

  expect(parsed.error?.issues.map((issue) => issue.message)).toStrictEqual([
    'give each file a path and one of fileID, noteID, pageID, and nothing else',
  ]);
});

test.each([
  ['a slash', ['garden/charts'], 'must be the name of a skill on your skill list'],
  ['a dot segment', ['..'], 'must be the name of a skill on your skill list'],
  [
    'a dot segment after its colon',
    ['screens:..'],
    'must be the name of a skill on your skill list',
  ],
  ['a line end', ['garden-charts\n'], 'must be the name of a skill on your skill list'],
  ['itself twice', ['garden', 'garden'], 'is the name of an earlier skill'],
])('it refuses a skill named with %s', (_name, skills, message) => {
  const parsed = setupTest().whole.safeParse({ language: 'bash', program: 'x', skills });

  expect(parsed.error?.issues.map((issue) => issue.message)).toStrictEqual([message]);
});

test('it refuses an eleventh skill', () => {
  const skills = Array.from({ length: 11 }, (_, index) => `skill-${String(index)}`);
  const parsed = setupTest().whole.safeParse({ language: 'bash', program: 'x', skills });

  expect(parsed.error?.issues.map((issue) => issue.message)).toStrictEqual([
    'set skills to a list of up to 10 skill names',
  ]);
});
