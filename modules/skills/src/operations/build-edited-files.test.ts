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
    'replaces a passage of the instructions, then appends',
    { changes: [{ find: 'Water', replace: 'Drench' }], append: 'Mulch.\n' },
    '---\nname: garden\n---\nDrench.\nMulch.\n',
    'Rows.\n',
  ],
  [
    'replaces one other file',
    { path: 'rows.md', body: 'Beds.\n' },
    '---\nname: garden\n---\nWater.\n',
    'Beds.\n',
  ],
  [
    'replaces the file that a path with ./ names',
    { path: './rows.md', body: 'Beds.\n' },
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
    files: [
      { path: 'SKILL.md', text: skillText },
      { path: 'rows.md', text: rowsText },
    ],
  });
});

test('#buildEditedFiles edits the header when the edit names SKILL.md', () => {
  const skill = {
    name: 'garden',
    description: 'Beds.',
    version: 'v1',
    body: 'Water.\n',
    coveredTools: [],
    files: new Map([['SKILL.md', '---\nname: garden\ndescription: Beds.\n---\nWater.\n']]),
  };

  const changes = [{ find: 'Beds.', replace: 'Rows.' }];

  expect(
    buildEditedFiles(skill, { name: 'garden', version: 'v1', path: 'SKILL.md', changes }),
  ).toStrictEqual({
    kind: 'edited',
    files: [{ path: 'SKILL.md', text: '---\nname: garden\ndescription: Rows.\n---\nWater.\n' }],
  });
});

test('#buildEditedFiles starts the first instructions on a new line after the frontmatter', () => {
  const skill = {
    name: 'garden',
    description: 'Beds.',
    version: 'v1',
    body: '',
    coveredTools: [],
    files: new Map([['SKILL.md', '---\nname: garden\n---']]),
  };

  expect(
    buildEditedFiles(skill, { name: 'garden', version: 'v1', append: 'Water.\n' }),
  ).toStrictEqual({
    kind: 'edited',
    files: [{ path: 'SKILL.md', text: '---\nname: garden\n---\nWater.\n' }],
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
    refusal: {
      kind: 'refused',
      problems: ['No file at rows.md. Read the skill to see its files.'],
    },
  });
});

test('#buildEditedFiles leaves a file past the limit to the check of the whole skill', () => {
  const skill = {
    name: 'garden',
    description: 'Beds.',
    version: 'v1',
    body: 'Water.\n',
    coveredTools: [],
    files: new Map([['SKILL.md', '---\nname: garden\n---\nWater.\n']]),
  };

  const body = 'a'.repeat(1024 * 1024 + 1);

  expect(buildEditedFiles(skill, { name: 'garden', version: 'v1', body })).toStrictEqual({
    kind: 'edited',
    files: [{ path: 'SKILL.md', text: `---\nname: garden\n---\n${body}` }],
  });
});

test.each([
  ['no-match', { changes: [{ find: 'Dig', replace: 'Hoe' }] }, { kind: 'no-match', change: 0 }],
  [
    'many-matches',
    { changes: [{ find: 'e', replace: 'a' }] },
    { kind: 'many-matches', change: 0, count: 2 },
  ],
])(
  '#buildEditedFiles refuses an edit with %s, and finds nothing in the header',
  (_case, edit, refused) => {
    const skill = {
      name: 'garden',
      description: 'Dig beds.',
      version: 'v1',
      body: 'Water beds.\n',
      coveredTools: [],
      files: new Map([
        ['SKILL.md', '---\nname: garden\ndescription: Dig beds.\n---\nWater beds.\n'],
      ]),
    };

    expect(buildEditedFiles(skill, { name: 'garden', version: 'v1', ...edit })).toStrictEqual({
      kind: 'refused',
      refusal: expect.objectContaining(refused),
    });
  },
);
