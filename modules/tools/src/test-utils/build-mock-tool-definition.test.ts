import { expect, test } from 'bun:test';
import { z } from 'zod';
import { buildToolRegistry } from '../build-tool-registry';
import { buildMockToolDefinition } from './build-mock-tool-definition';

test('it builds a tool that the registry takes, with a query in and a text out', () => {
  const tool = buildMockToolDefinition({ name: 'notes.read' });
  const registry = buildToolRegistry([tool], null);

  expect(registry.findTool('notes.read')?.definition.input).toMatchObject({
    type: 'object',
    properties: { query: { type: 'string' } },
    required: ['query'],
    additionalProperties: false,
  });
});

test('it takes the schemas and the effects that a test names', () => {
  const input = z.strictObject({ title: z.string() });
  const output = z.strictObject({ text: z.string(), id: z.string() });
  const declaration = { effects: ['schedule'], results: { id: 'owner_data' } } as const;
  const tool = buildMockToolDefinition({ name: 'notes.write', input, output, declaration });
  const registry = buildToolRegistry([tool], null);

  expect(registry.findTool('notes.write')?.definition.declaration).toMatchObject({
    effects: ['schedule'],
    results: { text: 'owner_data', id: 'owner_data' },
  });
});
