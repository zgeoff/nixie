import { expect, test } from 'bun:test';
import { buildToolRegistry } from '../build-tool-registry';
import { buildMockToolDefinition } from '../test-utils/build-mock-tool-definition';
import type { ToolSource } from '../types';
import { buildToolTextValues } from './build-tool-text-values';

test('it fills the owner name in a description and in each nested field description', () => {
  const registry = buildToolRegistry(
    [
      buildMockToolDefinition({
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

test('it fills the name the config sets by default as your human', () => {
  const registry = buildToolRegistry(
    [buildMockToolDefinition({ name: 'notes_read', description: 'Reads for {{ owner.name }}.' })],
    buildToolTextValues('your human'),
  );

  expect(registry.findTool('notes_read')?.definition.description).toBe('Reads for your human.');
});

test('it capitalises only the first letter of the name at a sentence start', () => {
  const registry = buildToolRegistry(
    [
      buildMockToolDefinition({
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
      buildMockToolDefinition({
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
      [buildMockToolDefinition({ name: 'notes_read', description: 'Reads {{ owner.title }}.' })],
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
        buildMockToolDefinition({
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
    [buildMockToolDefinition({ name: 'srv.read', description: 'Reads {{ owner.name }}.' })],
    null,
  );

  const source: ToolSource = {
    toolNames: () => ['srv.read'],
    findTool: (name) => outside.findTool(name),
  };

  const registry = buildToolRegistry([], buildToolTextValues('Ines'), [source]);

  expect(registry.findTool('srv.read')?.definition.description).toBe('Reads {{ owner.name }}.');
});
