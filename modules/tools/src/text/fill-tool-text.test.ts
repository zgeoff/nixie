import { expect, test } from 'bun:test';
import { buildToolRegistry } from '../build-tool-registry';
import { buildMockJsonToolDefinition } from '../test-utils/build-mock-json-tool-definition';
import type { ToolSource } from '../types';
import { buildToolTextValues } from './build-tool-text-values';

test('it fills the owner name in a description and in each nested field description', () => {
  const registry = buildToolRegistry(
    [
      buildMockJsonToolDefinition({
        name: 'notes_read',
        description: 'Reads for {{ owner.name }}.',
        input: {
          type: 'object',
          properties: {
            to: { type: 'string', description: 'the person {{ owner.name }} wrote to' },
            items: {
              type: 'array',
              items: {
                type: 'object',
                properties: { id: { type: 'string', description: 'for {{owner.name}}' } },
              },
            },
            either: { anyOf: [{ type: 'string', description: 'sent to {{ owner.name }}' }] },
          },
          additionalProperties: false,
        },
      }),
    ],
    buildToolTextValues('Ines'),
  );

  expect(registry.findTool('notes_read')?.definition).toMatchObject({
    description: 'Reads for Ines.',
    input: {
      properties: {
        to: { description: 'the person Ines wrote to' },
        items: { items: { properties: { id: { description: 'for Ines' } } } },
        either: { anyOf: [{ description: 'sent to Ines' }] },
      },
    },
  });
});

test('it capitalises only the first letter of the name at a sentence start', () => {
  const registry = buildToolRegistry(
    [
      buildMockJsonToolDefinition({
        name: 'notes_read',
        description: '{{ owner.nameAtSentenceStart }} reads.',
      }),
    ],
    buildToolTextValues('your human'),
  );

  expect(registry.findTool('notes_read')?.definition.description).toBe('Your human reads.');
});

test('it leaves the output schema unfilled', () => {
  const registry = buildToolRegistry(
    [
      buildMockJsonToolDefinition({
        name: 'notes_read',
        output: { properties: { text: { type: 'string', description: 'kept {{ anything }}' } } },
      }),
    ],
    buildToolTextValues('Ines'),
  );

  expect(registry.findTool('notes_read')?.definition.output).toMatchObject({
    properties: { text: { description: 'kept {{ anything }}' } },
  });
});

test('it throws for a path it holds no value for, naming the tool and the path', () => {
  expect(() =>
    buildToolRegistry(
      [
        buildMockJsonToolDefinition({
          name: 'notes_read',
          description: 'Reads {{ owner.title }}.',
        }),
      ],
      buildToolTextValues('Ines'),
    ),
  ).toThrowWithMessage(
    Error,
    'the text of the tool notes_read reads {{ owner.title }}, which it does not accept',
  );
});

test('it throws for a path in a nested field description', () => {
  expect(() =>
    buildToolRegistry(
      [
        buildMockJsonToolDefinition({
          name: 'notes_read',
          input: { properties: { to: { type: 'string', description: '{{ ownr.name }}' } } },
        }),
      ],
      buildToolTextValues('Ines'),
    ),
  ).toThrowWithMessage(Error, /notes_read.*ownr\.name/u);
});

test('it passes a source tool through with its braces as written', () => {
  const outside = buildToolRegistry(
    [buildMockJsonToolDefinition({ name: 'srv.read', description: 'Reads {{ owner.name }}.' })],
    null,
  );

  const source: ToolSource = {
    toolNames: () => ['srv.read'],
    findTool: (name) => outside.findTool(name),
  };

  const registry = buildToolRegistry([], buildToolTextValues('Ines'), [source]);

  expect(registry.findTool('srv.read')?.definition.description).toBe('Reads {{ owner.name }}.');
});

test('it leaves a const and an enum as written, so the schema keeps the value it declares', () => {
  const registry = buildToolRegistry(
    [
      buildMockJsonToolDefinition({
        name: 'notes_read',
        input: {
          properties: {
            literal: { const: { description: '{{ owner.name }}' } },
            kind: { enum: [{ description: '{{ nobody.here }}' }] },
          },
        },
      }),
    ],
    buildToolTextValues('Ines'),
  );

  expect(registry.findTool('notes_read')?.definition.input).toMatchObject({
    properties: {
      literal: { const: { description: '{{ owner.name }}' } },
      kind: { enum: [{ description: '{{ nobody.here }}' }] },
    },
  });
});

test('it fills the description of a field that is named const', () => {
  const registry = buildToolRegistry(
    [
      buildMockJsonToolDefinition({
        name: 'notes_read',
        input: {
          properties: { const: { type: 'string', description: 'for {{ owner.name }}' } },
        },
      }),
    ],
    buildToolTextValues('Ines'),
  );

  expect(registry.findTool('notes_read')?.definition.input).toMatchObject({
    properties: { const: { description: 'for Ines' } },
  });
});

test('it keeps braces that a backslash escapes', () => {
  const registry = buildToolRegistry(
    [
      buildMockJsonToolDefinition({
        name: 'notes_read',
        description: String.raw`Reads \{{ path }} values.`,
      }),
    ],
    buildToolTextValues('Ines'),
  );

  expect(registry.findTool('notes_read')?.definition.description).toBe('Reads {{ path }} values.');
});

test('it parses calls of a filled tool whose schema has an $id, in each registry', () => {
  const definition = buildMockJsonToolDefinition({
    name: 'notes_read',
    input: {
      $id: 'https://schemas.example.test/notes-read',
      properties: { query: { type: 'string', description: 'for {{ owner.name }}' } },
      $defs: { tag: { $id: 'https://schemas.example.test/tag', type: 'string' } },
    },
  });

  const parsed = [1, 2].map(() =>
    buildToolRegistry([definition], buildToolTextValues('Ines'))
      .findTool('notes_read')
      ?.parseInput({ query: 'a' }),
  );

  expect(parsed).toStrictEqual([{ isValid: true }, { isValid: true }]);
});
