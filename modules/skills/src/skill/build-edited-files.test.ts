import { expect, test } from 'bun:test';
import { buildEditedFiles } from './build-edited-files';

test.each([
  { edit: { body: 'New' }, expected: 'New' },
  { edit: { changes: [{ find: 'Old', replace: 'New' }], append: ' notes' }, expected: 'New notes' },
  { edit: { append: ' notes' }, expected: 'Old notes' },
])('it keeps the header and other files when editing just the instructions with $edit', (row) => {
  const files = new Map([
    ['SKILL.md', '---\ndescription: Old\n---\nOld'],
    ['places.md', 'Old'],
  ]);

  expect(buildEditedFiles(files, row.edit)).toStrictEqual({
    status: 'edited',
    files: [
      { path: 'SKILL.md', text: `---\ndescription: Old\n---\n${row.expected}` },
      { path: 'places.md', text: 'Old' },
    ],
  });
});

test('it starts the first instructions on a new line after the frontmatter', () => {
  const files = new Map([['SKILL.md', '---\nname: routes\n---']]);

  expect(buildEditedFiles(files, { append: 'Read the map.' })).toStrictEqual({
    status: 'edited',
    files: [{ path: 'SKILL.md', text: '---\nname: routes\n---\nRead the map.' }],
  });
});

test('it accepts the same relative file path as a skill read', () => {
  const files = new Map([['maps/west.md', 'Go west.']]);

  expect(buildEditedFiles(files, { path: './maps/west.md', body: 'Turn west.' })).toStrictEqual({
    status: 'edited',
    files: [{ path: 'maps/west.md', text: 'Turn west.' }],
  });
});

test('it edits the header when given the full path of the instructions', () => {
  const files = new Map([['SKILL.md', '---\ndescription: Old\n---\nOld']]);

  expect(
    buildEditedFiles(files, {
      path: 'SKILL.md',
      changes: [{ find: 'description: Old', replace: 'description: New' }],
    }),
  ).toStrictEqual({
    status: 'edited',
    files: [{ path: 'SKILL.md', text: '---\ndescription: New\n---\nOld' }],
  });
});

test.each([
  { edit: {}, reason: 'Give body, changes or append' },
  { edit: { body: 'New', append: ' instructions' }, reason: 'Give body on its own' },
  {
    edit: { body: 'New', changes: [{ find: 'New', replace: 'Old' }] },
    reason: 'Give body on its own',
  },
  { edit: { path: '../other.md', body: 'New' }, reason: 'No file' },
  { edit: { changes: [{ find: 'Old', replace: 'New' }] }, reason: 'matched 2 times' },
  {
    edit: {
      changes: [
        { find: 'Old', replace: 'New', all: true },
        { find: 'Old', replace: '' },
      ],
    },
    reason: 'Change 1 matched nothing',
  },
])('it refuses the whole edit when the request fails with $reason', (row) => {
  const files = new Map([['SKILL.md', 'Old and Old']]);

  expect(buildEditedFiles(files, row.edit)).toStrictEqual({
    status: 'error',
    message: expect.stringContaining(row.reason),
  });
});
