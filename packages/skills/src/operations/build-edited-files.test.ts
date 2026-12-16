import { expect, test } from 'bun:test';
import { buildEditedFiles } from './build-edited-files.ts';

test.each([
  [
    'replaces the instructions and keeps the frontmatter',
    { body: 'Sow.\n' },
    '---\nname: garden\n---\nSow.\n',
    'Rows.\n',
  ],
  [
    'appends to the instructions',
    { append: 'Mulch.\n' },
    '---\nname: garden\n---\nWater.\nMulch.\n',
    'Rows.\n',
  ],
  [
    'replaces one other file',
    { path: 'rows.md', body: 'Beds.\n' },
    '---\nname: garden\n---\nWater.\n',
    'Beds.\n',
  ],
])('#buildEditedFiles %s', (_case, edit, skillText, rowsText) => {
  const skill = {
    name: 'garden',
    description: 'Beds.',
    version: 'v1',
    body: 'Water.\n',
    coveredTools: [],
    files: new Map([
      ['SKILL.md', '---\nname: garden\n---\nWater.\n'],
      ['rows.md', 'Rows.\n'],
    ]),
  };

  expect(buildEditedFiles(skill, { name: 'garden', version: 'v1', ...edit })).toStrictEqual({
    kind: 'edited',
    files: { 'SKILL.md': skillText, 'rows.md': rowsText },
  });
});

test('#buildEditedFiles refuses a path the skill does not hold', () => {
  const skill = {
    name: 'garden',
    description: 'Beds.',
    version: 'v1',
    body: 'Water.\n',
    coveredTools: [],
    files: new Map([['SKILL.md', '---\nname: garden\n---\nWater.\n']]),
  };

  expect(
    buildEditedFiles(skill, { name: 'garden', version: 'v1', path: 'rows.md', body: 'Beds.' }),
  ).toStrictEqual({
    kind: 'refused',
    problems: ['No file at rows.md. Use skills_read to list the files.'],
  });
});
