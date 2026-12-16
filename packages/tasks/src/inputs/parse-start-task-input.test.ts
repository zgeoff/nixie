import { expect, test } from 'bun:test';
import { parseStartTaskInput } from './parse-start-task-input.ts';

test('it trims the name and the brief, and keeps the tools', () => {
  expect(
    parseStartTaskInput({ name: ' Kettles ', brief: ' Compare them. ', tools: ['notes_list'] }),
  ).toStrictEqual({
    kind: 'valid',
    input: { name: 'Kettles', brief: 'Compare them.', tools: ['notes_list'] },
  });
});

test.each([
  ['a blank name', { name: ' ', brief: 'Compare them.' }],
  ['a name over 120 characters', { name: 'k'.repeat(121), brief: 'Compare them.' }],
  ['a blank brief', { name: 'Kettles', brief: '' }],
  ['tools that are not names', { name: 'Kettles', brief: 'Compare them.', tools: [1] }],
  ['no object', 'Kettles'],
])('it refuses %s', (_case, input) => {
  expect(parseStartTaskInput(input)).toMatchObject({ kind: 'invalid' });
});
