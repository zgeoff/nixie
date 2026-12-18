import { expect, test } from 'bun:test';
import { checkWrittenSkill } from './check-written-skill.ts';

test('#checkWrittenSkill accepts a skill within the limits', () => {
  expect(
    checkWrittenSkill('compost', {
      'SKILL.md': '---\nname: compost\ndescription: Turns the heap.\n---\nTurn it weekly.\n',
    }),
  ).toStrictEqual({
    kind: 'checked',
    skill: expect.objectContaining({ name: 'compost', body: 'Turn it weekly.\n' }),
  });
});

test('#checkWrittenSkill keeps a file with CRLF line ends with LF line ends', () => {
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

test('#checkWrittenSkill keeps a lone surrogate as the replacement character', () => {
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

test('#checkWrittenSkill refuses a skill whose files pass 10 MiB in all', () => {
  const filler = 'x'.repeat(960_000);

  const entries: [string, string][] = [
    ['SKILL.md', '---\nname: beds\ndescription: Lists the beds.\n---\nRead each bed.\n'],
    ...Array.from({ length: 11 }, (_unused, index): [string, string] => [
      `beds/bed-${String(index)}.md`,
      filler,
    ]),
  ];

  const files = Object.fromEntries(entries);

  expect(checkWrittenSkill('beds', files)).toStrictEqual({
    kind: 'refused',
    problems: ['beds: the files are past the 10485760-byte limit in all'],
  });
});

test('#checkWrittenSkill refuses a path outside the folder', () => {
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
