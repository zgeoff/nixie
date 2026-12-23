import { expect, test } from 'bun:test';
import { checkWrittenSkill } from './check-written-skill.ts';

test('it accepts a skill within the limits', () => {
  expect(
    checkWrittenSkill('compost', {
      'SKILL.md': '---\nname: compost\ndescription: Turns the heap.\n---\nTurn it weekly.\n',
    }),
  ).toStrictEqual({
    kind: 'checked',
    skill: expect.objectContaining({ name: 'compost', body: 'Turn it weekly.\n' }),
  });
});

test('it keeps a file with CRLF line ends with LF line ends', () => {
  expect(
    checkWrittenSkill('compost', {
      'SKILL.md': '---\nname: compost\ndescription: Turns the heap.\n---\nTurn it weekly.\n',
      'heap.md': 'Turn it.\r\nWater it.\r\n',
    }),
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
    checkWrittenSkill('compost', {
      'SKILL.md': '---\nname: compost\ndescription: Turns the heap.\n---\nTurn it weekly.\n',
      'heap.md': 'Turn it \uD83C weekly.\n',
    }),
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
      {
        'SKILL.md': '---\nname: beds\ndescription: Lists the beds.\n---\nRead each bed.\n',
        'beds/bed-1.md': 'Kale.',
        'beds/bed-2.md': 'Leeks.',
      },
      70,
    ),
  ).toStrictEqual({
    kind: 'refused',
    problems: ['beds: the files are past the 70-byte limit in all'],
  });
});

test('it refuses a path outside the folder', () => {
  expect(
    checkWrittenSkill('compost', {
      'SKILL.md': '---\nname: compost\ndescription: Turns the heap.\n---\nTurn it weekly.\n',
      '../heap.md': 'Heap.',
    }),
  ).toStrictEqual({
    kind: 'refused',
    problems: expect.arrayContaining(["../heap.md: the path is outside the skill's folder"]),
  });
});
