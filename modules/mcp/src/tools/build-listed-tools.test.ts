import { expect, test } from 'bun:test';
import { buildListedTools } from './build-listed-tools.ts';

test('it reads a tool with no hint as one that changes things, and one with no words as saying nothing', () => {
  const inputSchema = { type: 'object' };

  const tools = buildListedTools([
    { name: 'prune', inputSchema },
    {
      name: 'count',
      description: ' Counts trees. ',
      inputSchema,
      annotations: { readOnlyHint: true },
    },
  ]);

  expect(tools).toStrictEqual([
    {
      name: 'prune',
      description: 'The server says nothing about this tool.',
      inputSchema,
      isReadOnly: false,
    },
    { name: 'count', description: 'Counts trees.', inputSchema, isReadOnly: true },
  ]);
});

test('it leaves out each tool that it cannot check, and keeps the rest', () => {
  const inputSchema = { type: 'object' };

  const tools = buildListedTools([
    { name: 'prune the tree', inputSchema },
    { name: 'water', inputSchema: { type: 'object', not: {} } },
    { name: 'count', inputSchema, annotations: { readOnlyHint: 'yes' } },
    { inputSchema },
    { inputSchema },
    { name: '', inputSchema },
    { name: '', inputSchema },
    { name: 'dig', inputSchema },
  ]);

  expect(tools.map((tool) => tool.name)).toStrictEqual(['dig']);
});

test.each([
  ['two tools with one name', [{ name: 'dig' }, { name: 'dig' }]],
  ['more than 200 tools', Array.from({ length: 201 }, (_, index) => ({ name: `dig${index}` }))],
  [
    'a form over 64 KiB',
    [{ name: 'dig', inputSchema: { type: 'object', description: 'a'.repeat(65_536) } }],
  ],
])('it refuses a listing with %s', (_name, listing) => {
  expect(() => buildListedTools(listing)).toThrow();
});
