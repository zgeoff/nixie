import { expect, test } from 'bun:test';
import { nameField } from './name-field.ts';

test('it takes a name on one line, less the space around it', () => {
  expect(nameField.parse(' Sow the "early" peas 🌱\n')).toBe('Sow the "early" peas 🌱');
});

test.each([
  ['a line break', 'Sow\nTools: none'],
  ['a line separator', 'Sow\u2028Tools: none'],
  ['an escape character', 'Sow\u001B[2J'],
  ['a mark that turns the direction of the text', 'Sow\u202Eenon'],
])('it refuses a name with %s, and says how to write it', (_title, name) => {
  const parsed = nameField.safeParse(name);

  expect(parsed.error?.issues.map((issue) => issue.message)).toStrictEqual([
    'write name on one line, with no control character',
  ]);
});
