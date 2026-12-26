import { expect, test } from 'bun:test';
import { checkWrittenSkill } from './check-written-skill.ts';

test('it accepts a skill within the limits', () => {
  expect(
    checkWrittenSkill('compost', [
      {
        path: 'SKILL.md',
        text: '---\nname: compost\ndescription: Turns the heap.\n---\nTurn it weekly.\n',
      },
    ]),
  ).toStrictEqual({
    kind: 'checked',
    skill: expect.objectContaining({ name: 'compost', body: 'Turn it weekly.\n' }),
  });
});

test('it keeps a file with CRLF line ends with LF line ends', () => {
  expect(
    checkWrittenSkill('compost', [
      {
        path: 'SKILL.md',
        text: '---\nname: compost\ndescription: Turns the heap.\n---\nTurn it weekly.\n',
      },
      { path: 'heap.md', text: 'Turn it.\r\nWater it.\r\n' },
    ]),
  ).toStrictEqual({
    kind: 'checked',
    skill: expect.objectContaining({
      files: new Map([
        ['SKILL.md', '---\nname: compost\ndescription: Turns the heap.\n---\nTurn it weekly.\n'],
        ['heap.md', 'Turn it.\nWater it.\n'],
      ]),
    }),
  });
});

test('it keeps a lone surrogate as the replacement character', () => {
  expect(
    checkWrittenSkill('compost', [
      {
        path: 'SKILL.md',
        text: '---\nname: compost\ndescription: Turns the heap.\n---\nTurn it weekly.\n',
      },
      { path: 'heap.md', text: 'Turn it \uD83C weekly.\n' },
    ]),
  ).toStrictEqual({
    kind: 'checked',
    skill: expect.objectContaining({
      files: new Map([
        ['SKILL.md', '---\nname: compost\ndescription: Turns the heap.\n---\nTurn it weekly.\n'],
        ['heap.md', 'Turn it \uFFFD weekly.\n'],
      ]),
    }),
  });
});

test('it refuses a skill whose files pass the limit in all', () => {
  expect(
    checkWrittenSkill(
      'beds',
      [
        {
          path: 'SKILL.md',
          text: '---\nname: beds\ndescription: Lists the beds.\n---\nRead each bed.\n',
        },
        { path: 'beds/bed-1.md', text: 'Kale.' },
        { path: 'beds/bed-2.md', text: 'Leeks.' },
      ],
      70,
    ),
  ).toStrictEqual({
    kind: 'refused',
    problems: ['beds: the files are past the 70-byte limit in all'],
  });
});

test('it refuses a description that writes a hidden character as an escape', () => {
  expect(
    checkWrittenSkill('compost', [
      {
        path: 'SKILL.md',
        text: '---\nname: compost\ndescription: "Turns \\u202E the heap."\n---\nTurn it weekly.\n',
      },
    ]),
  ).toStrictEqual({
    kind: 'refused',
    problems: [
      'skills/compost/SKILL.md: description: it holds U+202E, a hidden or bidirectional control character',
    ],
  });
});

test('it refuses a path outside the folder', () => {
  expect(
    checkWrittenSkill('compost', [
      {
        path: 'SKILL.md',
        text: '---\nname: compost\ndescription: Turns the heap.\n---\nTurn it weekly.\n',
      },
      { path: '../heap.md', text: 'Heap.' },
    ]),
  ).toStrictEqual({
    kind: 'refused',
    problems: expect.arrayContaining(["../heap.md: the path is outside the skill's folder"]),
  });
});

test.each(['heap.md', 'Heap.md'])(
  'it refuses the second of two files at one path, given as %s, in place of losing one',
  (path) => {
    expect(
      checkWrittenSkill('compost', [
        {
          path: 'SKILL.md',
          text: '---\nname: compost\ndescription: Turns the heap.\n---\nTurn it weekly.\n',
        },
        { path: 'heap.md', text: 'Turn it.' },
        { path, text: 'Leave it.' },
      ]),
    ).toStrictEqual({
      kind: 'refused',
      problems: [`${path}: the path names a file that an earlier path names`],
    });
  },
);
