import { expect, test } from 'bun:test';
import type { WireListing } from '@heynixie/contract';
import { renderOperationTypes } from './render-operation-types.ts';

test.each([
  ['a string', { type: 'string' }, 'string'],
  ['an integer as a number', { type: 'integer', minimum: 0 }, 'number'],
  ['a boolean', { type: 'boolean' }, 'boolean'],
  ['a const in single quotes', { const: "it's" }, String.raw`'it\'s'`],
  ['an enum as a union', { enum: ['a', 'b'] }, "'a' | 'b'"],
  ['a nullable through anyOf', { anyOf: [{ type: 'string' }, { type: 'null' }] }, 'string | null'],
  ['a type list as a union', { type: ['string', 'null'] }, 'string | null'],
  [
    'an array of a union in parentheses',
    { type: 'array', items: { enum: ['a', 'b'] } },
    "readonly ('a' | 'b')[]",
  ],
  [
    'an array of arrays in parentheses',
    { type: 'array', items: { type: 'array', items: { type: 'string' } } },
    'readonly (readonly string[])[]',
  ],
  [
    'an array of objects with no parentheses',
    {
      type: 'array',
      items: { type: 'object', properties: { title: { type: 'string' } }, required: ['title'] },
    },
    'readonly {\n      readonly title: string;\n    }[]',
  ],
  [
    'a record',
    { type: 'object', additionalProperties: { type: 'number' } },
    'Readonly<Record<string, number>>',
  ],
  [
    'an empty object that additionalProperties closes',
    { type: 'object', properties: {}, additionalProperties: false },
    'Readonly<Record<string, never>>',
  ],
  [
    'an object with no properties and no additionalProperties as open',
    { type: 'object' },
    'Readonly<Record<string, unknown>>',
  ],
  [
    'an object with properties as its named fields alone, even when it is open',
    { type: 'object', properties: { title: { type: 'string' } }, required: ['title'] },
    '{\n      readonly title: string;\n    }',
  ],
  [
    'an object that additionalProperties true opens',
    { type: 'object', additionalProperties: true },
    'Readonly<Record<string, unknown>>',
  ],
  ['a schema it does not know as unknown', { not: {} }, 'unknown'],
])('it renders %s', (_case, output, expected) => {
  const listing: WireListing = {
    operation: 'example.read',
    description: 'Reads a note.',
    input: { type: 'object', properties: {} },
    output,
    refusal: null,
    effects: ['example.read'],
  };

  expect(renderOperationTypes([listing])).toContain(`    readonly output: ${expected};\n`);
});

test('it marks optional fields and writes each field mark as a comment above its field', () => {
  const text = renderOperationTypes([
    {
      operation: 'example.read',
      description: 'Reads a note.',
      input: { type: 'object', properties: {} },
      output: {
        type: 'object',
        properties: {
          noteID: { type: 'string', field: 'id', subjectType: 'example.note' },
          'due-at': { type: 'integer', field: 'time' },
        },
        required: ['noteID'],
      },
      refusal: null,
      effects: ['example.read'],
    },
  ]);

  expect(text).toContain(
    [
      '    readonly output: {',
      '      // field: id of example.note',
      "      readonly noteID: (string & { readonly subjectType?: 'example.note' });",
      '',
      '      // field: time',
      "      readonly 'due-at'?: number;",
      '    };',
    ].join('\n'),
  );
});

test('it sorts the operations by name, keeps each description and effects, and types a missing refusal as never', () => {
  const text = renderOperationTypes([
    {
      operation: 'example.write',
      description: 'Writes a note.',
      input: { type: 'object', properties: {}, additionalProperties: false },
      output: { type: 'object', properties: {}, additionalProperties: false },
      refusal: null,
      effects: ['example.note', 'example.tag'],
    },
    {
      operation: 'example.list',
      description: 'Lists notes.',
      input: { type: 'object', properties: {}, additionalProperties: false },
      output: { type: 'object', properties: {}, additionalProperties: false },
      refusal: null,
      effects: [],
    },
  ]);

  expect(text).toBe(
    [
      '// Generated from the operations your capability reaches. Do not edit: run',
      '// bun run contract:operations and review the diff.',
      "declare module '@heynixie/contract' {",
      'interface Operations {',
      '  // Lists notes.',
      '  // effects: none',
      "  readonly 'example.list': {",
      '    readonly input: Readonly<Record<string, never>>;',
      '    readonly output: Readonly<Record<string, never>>;',
      '    readonly refusal: never;',
      '  };',
      '',
      '  // Writes a note.',
      '  // effects: example.note, example.tag',
      "  readonly 'example.write': {",
      '    readonly input: Readonly<Record<string, never>>;',
      '    readonly output: Readonly<Record<string, never>>;',
      '    readonly refusal: never;',
      '  };',
      '}',
      '}',
      '',
    ].join('\n'),
  );
});
