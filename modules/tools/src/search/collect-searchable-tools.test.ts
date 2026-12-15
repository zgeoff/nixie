import { expect, test } from 'bun:test';
import { z } from 'zod';
import { buildToolRegistry } from '../build-tool-registry';
import { buildMockToolDefinition } from '../test-utils/build-mock-tool-definition';
import { testToolTextValues } from '../test-utils/test-tool-text-values';
import { collectSearchableTools } from './collect-searchable-tools';

function setupTest() {
  const phoneInput = z.strictObject({ to: z.string(), text: z.string() });

  const tools = [
    buildMockToolDefinition({
      name: 'phone.send',
      description: 'Sends a text message.',
      input: phoneInput,
    }),
    buildMockToolDefinition({ name: 'seeds.order', description: 'Orders seeds.' }),
  ];

  return { registry: buildToolRegistry(tools, testToolTextValues) };
}

test('it gives each deferred tool the run holds its description, argument names and hint', () => {
  const ctx = setupTest();

  const searchable = collectSearchableTools(
    ['mcp__nixie__phone_send', 'mcp__nixie__seeds_order'],
    ['phone.send', 'seeds.order'],
    {
      registry: ctx.registry,
      toolGroups: { ownerName: 'Robin', featureGroups: [], serverDescriptions: {} },
    },
  );

  expect(searchable).toStrictEqual([
    {
      name: 'mcp__nixie__phone_send',
      description: 'Sends a text message.',
      argumentNames: ['to', 'text'],
      hint: 'your own number, to read and send texts.',
    },
    {
      name: 'mcp__nixie__seeds_order',
      description: 'Orders seeds.',
      argumentNames: ['query'],
      hint: null,
    },
  ]);
});

test('it leaves out a deferred tool that the run no longer holds', () => {
  const ctx = setupTest();

  const searchable = collectSearchableTools(
    ['mcp__nixie__phone_send', 'mcp__nixie__seeds_order'],
    ['seeds.order'],
    { registry: ctx.registry },
  );

  expect(searchable.map((tool) => tool.name)).toStrictEqual(['mcp__nixie__seeds_order']);
});
