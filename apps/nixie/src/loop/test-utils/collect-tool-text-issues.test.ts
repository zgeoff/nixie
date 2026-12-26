import { expect, test } from 'bun:test';
import { collectToolTextIssues } from './collect-tool-text-issues.ts';

test.each([
  ['a field with no description', 'Digs.', { bed: {} }, 'garden_dig does not describe bed'],
  [
    'a tool that is not there',
    'Digs. To water it, use garden_water.',
    {},
    'garden_dig names garden_water, which is no tool here',
  ],
  ['an unfilled name', 'Digs for {{ owner.name }}.', {}, 'garden_dig leaves a name unfilled'],
  [
    'another name for the user',
    'Digs.',
    { bed: { description: 'The bed the owner chose.' } },
    'garden_dig calls the user otherwise',
  ],
])('it finds %s', (_case, description, properties, issue) => {
  const issues = collectToolTextIssues([
    { name: 'garden_dig', description, inputSchema: { type: 'object', properties } },
  ]);

  expect(issues).toStrictEqual([issue]);
});

test('it finds a tool whose input is a choice of objects', () => {
  const issues = collectToolTextIssues([
    { name: 'garden_dig', description: 'Digs.', inputSchema: { oneOf: [{ type: 'object' }] } },
  ]);

  expect(issues).toStrictEqual(['garden_dig takes no object at its root']);
});

test('it finds nothing in a text that names its own tool and a value of a field', () => {
  const how = { enum: ['by_hand'], description: 'by_hand takes a spade.' };

  const issues = collectToolTextIssues([
    {
      name: 'garden_dig',
      description: 'Digs as garden_dig does.',
      inputSchema: { type: 'object', properties: { how } },
    },
  ]);

  expect(issues).toStrictEqual([]);
});
