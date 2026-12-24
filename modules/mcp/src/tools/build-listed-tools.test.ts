import { expect, test } from 'bun:test';
import { buildListedTools } from './build-listed-tools.ts';

test('it reads what each tool says of itself', () => {
  const listed = buildListedTools('orchard', [
    { name: 'prune', inputSchema: { type: 'object' } },
    {
      name: 'count',
      description: ' Counts trees. ',
      inputSchema: { type: 'object' },
      outputSchema: { type: 'object' },
      annotations: { readOnlyHint: true, destructiveHint: true },
    },
  ]);

  expect(listed).toStrictEqual({
    tools: [
      {
        name: 'prune',
        description: 'The server says nothing about this tool.',
        inputSchema: { type: 'object' },
        outputSchema: null,
        isReadOnly: false,
        isUndoable: false,
      },
      {
        name: 'count',
        description: 'Counts trees.',
        inputSchema: { type: 'object' },
        outputSchema: { type: 'object' },
        isReadOnly: true,
        isUndoable: true,
      },
    ],
    leftOut: [],
  });
});

test.each([
  ['nothing', undefined, [false, false]],
  ['only a title', { title: 'Prune' }, [false, false]],
  ['that it writes', { readOnlyHint: false }, [false, false]],
  ['that it destroys nothing', { destructiveHint: false }, [false, true]],
])(
  'it reads whether a tool only reads and can be undone when it says %s',
  (_name, annotations, read) => {
    const listed = buildListedTools('orchard', [
      {
        name: 'prune',
        inputSchema: { type: 'object' },
        ...(annotations === undefined ? {} : { annotations }),
      },
    ]);

    expect(listed.tools.map((tool) => [tool.isReadOnly, tool.isUndoable])).toStrictEqual([read]);
  },
);

test('it leaves out a tool that needs an argument its form does not name, and keeps one whose branch names it', () => {
  const needsHose = { type: 'object', properties: { bed: {} }, required: ['bed', 'hose'] };

  const listed = buildListedTools('orchard', [
    { name: 'water', inputSchema: needsHose },
    { name: 'soak', inputSchema: { ...needsHose, anyOf: [{ properties: { hose: {} } }] } },
  ]);

  expect({ kept: listed.tools.map((tool) => tool.name), leftOut: listed.leftOut }).toStrictEqual({
    kept: ['soak'],
    leftOut: [{ name: 'water', reason: "it needs an argument that its form doesn't name" }],
  });
});

test('it leaves out each tool that it cannot offer with the reason, and keeps the rest', () => {
  const badPart = { type: 'object', properties: { tree: { $ref: '#/$defs/none' } } };

  const listed = buildListedTools('orchard', [
    { name: 'prune the tree', inputSchema: { type: 'object' } },
    { inputSchema: { type: 'object' } },
    { name: 'a'.repeat(57), inputSchema: { type: 'object' } },
    { name: 'a'.repeat(56), inputSchema: { type: 'object' } },
    { name: 'dig-bed', inputSchema: { type: 'object' } },
    { name: 'Dig.Bed', inputSchema: { type: 'object' } },
    { name: 'water', inputSchema: { type: 'object', not: {} } },
    { name: 'graft', inputSchema: { type: 'object' }, outputSchema: badPart },
    { name: 'count', inputSchema: { type: 'object' }, annotations: { readOnlyHint: 'yes' } },
  ]);

  expect({ names: listed.tools.map((tool) => tool.name), leftOut: listed.leftOut }).toStrictEqual({
    names: ['a'.repeat(56), 'dig-bed'],
    leftOut: [
      {
        name: 'prune the tree',
        reason: 'its name must be letters, digits, dots, hyphens and underscores',
      },
      {
        name: 'a tool with no name',
        reason: 'its name must be letters, digits, dots, hyphens and underscores',
      },
      {
        name: 'a'.repeat(57),
        reason: "its name is too long, because with the server's name it takes over 64 characters",
      },
      {
        name: 'Dig.Bed',
        reason: 'another tool of the server has the same name but for a dot, a hyphen or a capital',
      },
      { name: 'water', reason: "nixie can't check its input against the form that it gives" },
      { name: 'graft', reason: "nixie can't check its answer against the form that it gives" },
      { name: 'count', reason: 'what it says about itself is neither true nor false' },
    ],
  });
});

test.each([
  ['two tools with one name', [{ name: 'dig' }, { name: 'dig' }]],
  ['more than 200 tools', Array.from({ length: 201 }, (_, index) => ({ name: `dig${index}` }))],
  [
    'an input form over 64 KiB',
    [{ name: 'dig', inputSchema: { type: 'object', description: 'a'.repeat(65_536) } }],
  ],
  [
    'an output form over 64 KiB',
    [{ name: 'dig', outputSchema: { type: 'object', description: 'a'.repeat(65_536) } }],
  ],
])('it refuses a listing with %s', (_name, listing) => {
  expect(() => buildListedTools('orchard', listing)).toThrow();
});
