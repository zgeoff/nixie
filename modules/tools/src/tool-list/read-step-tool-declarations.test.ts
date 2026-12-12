import { expect, test } from 'bun:test';
import { z } from 'zod';
import { buildToolRegistry } from '../build-tool-registry';
import { buildToolSearchTool } from '../search/build-tool-search-tool';
import { buildMockToolDefinition } from '../test-utils/build-mock-tool-definition';
import { testToolTextValues } from '../test-utils/test-tool-text-values';
import { readStepToolDeclarations } from './read-step-tool-declarations';
import { readToolDeclarations } from './read-tool-declarations';

function setupTest() {
  const bedInput = z.strictObject({ bed: z.int() });
  const seedInput = z.strictObject({ packets: z.int() });

  const tools = [
    buildMockToolDefinition({
      name: 'beds.read',
      description: 'Reads one bed.',
      loaded: true,
      input: bedInput,
    }),
    buildMockToolDefinition({
      name: 'seeds.order',
      description: 'Orders seeds.',
      input: seedInput,
    }),
    buildToolSearchTool(),
  ];

  return { registry: buildToolRegistry(tools, testToolTextValues) };
}

test('it flags each deferred tool and ends with the search tool when tool search is on', async () => {
  const ctx = setupTest();

  const declarations = await readStepToolDeclarations(
    { tools: ['beds.read', 'seeds.order', 'tool.search'] },
    { registry: ctx.registry },
    true,
  );

  expect(
    declarations.map((declaration) => ({
      name: declaration.name,
      isDeferred: declaration.isDeferred ?? false,
    })),
  ).toStrictEqual([
    { name: 'mcp__nixie__beds_read', isDeferred: false },
    { name: 'mcp__nixie__seeds_order', isDeferred: true },
    { name: 'mcp__nixie__tool_search', isDeferred: false },
  ]);
});

test('it flags no tool and offers no search tool when tool search is off', async () => {
  const ctx = setupTest();

  const declarations = await readStepToolDeclarations(
    { tools: ['beds.read', 'seeds.order', 'tool.search'] },
    { registry: ctx.registry },
    false,
  );

  expect(
    declarations.map((declaration) => ({
      name: declaration.name,
      isDeferred: declaration.isDeferred ?? false,
    })),
  ).toStrictEqual([
    { name: 'mcp__nixie__beds_read', isDeferred: false },
    { name: 'mcp__nixie__seeds_order', isDeferred: false },
  ]);
});

test('it lists no search tool to an older guest, even from a run that lists it', async () => {
  const ctx = setupTest();

  const declarations = await readToolDeclarations(
    { tools: ['beds.read', 'tool.search'] },
    { registry: ctx.registry },
  );

  expect(declarations.map((declaration) => declaration.name)).toStrictEqual(['beds.read']);
});
