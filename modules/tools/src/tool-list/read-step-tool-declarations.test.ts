import { expect, mock, test } from 'bun:test';
import { z } from 'zod';
import { buildToolRegistry } from '../build-tool-registry';
import { buildToolSearchTool } from '../search/build-tool-search-tool';
import { buildMockToolDefinition } from '../test-utils/build-mock-tool-definition';
import { buildServerToolSource } from '../test-utils/build-server-tool-source';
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
    buildMockToolDefinition({ name: 'memory.recall', loaded: true }),
    buildMockToolDefinition({ name: 'phone.send' }),
    buildMockToolDefinition({ name: 'phone.read' }),
    buildMockToolDefinition({ name: 'gmail.read' }),
    buildMockToolDefinition({ name: 'image.draw' }),
    buildToolSearchTool(),
  ];

  const server = buildServerToolSource(['boxxy.open', 'boxxy.Open', 'boxxy.close']);

  const served = buildToolRegistry(
    [buildMockToolDefinition({ name: 'tracker.open', loaded: true })],
    testToolTextValues,
  );

  const registry = buildToolRegistry(tools, testToolTextValues, [
    server.source,
    { toolNames: () => served.toolNames, serverIDs: () => ['tracker'], findTool: served.findTool },
  ]);

  return { server, registry };
}

test('it flags each deferred tool and ends with the search tool when tool search is on', async () => {
  const ctx = setupTest();

  const listing = await readStepToolDeclarations(
    { tools: ['beds.read', 'seeds.order', 'tool.search'] },
    { registry: ctx.registry },
    true,
  );

  expect(
    listing.tools.map((declaration) => ({
      name: declaration.name,
      isDeferred: declaration.isDeferred ?? false,
    })),
  ).toStrictEqual([
    { name: 'mcp__nixie__beds_read', isDeferred: false },
    { name: 'mcp__nixie__seeds_order', isDeferred: true },
    { name: 'mcp__nixie__tool_search', isDeferred: false },
  ]);

  expect(listing.groups).toBeUndefined();
});

test('it flags no tool and offers no search tool when tool search is off', async () => {
  const ctx = setupTest();

  const listing = await readStepToolDeclarations(
    { tools: ['beds.read', 'seeds.order', 'tool.search'] },
    { registry: ctx.registry, toolGroups: { ownerName: 'Robin', serverDescriptions: {} } },
    false,
  );

  expect(
    listing.tools.map((declaration) => ({
      name: declaration.name,
      isDeferred: declaration.isDeferred ?? false,
    })),
  ).toStrictEqual([
    { name: 'mcp__nixie__beds_read', isDeferred: false },
    { name: 'mcp__nixie__seeds_order', isDeferred: false },
  ]);

  expect(listing.groups).toBeUndefined();
});

test('it groups only the deferred declarations that survive scope, pin and case checks', async () => {
  const ctx = setupTest();

  ctx.server.expose(['boxxy.open', 'boxxy.Open', 'boxxy.close']);

  const readConnectionScope = mock(() =>
    Promise.resolve({ heldBack: ['gmail.read'], connections: [] }),
  );

  const listing = await readStepToolDeclarations(
    {
      tools: ['memory.recall', 'phone.send', 'phone.read', 'gmail.read', 'image.draw', 'boxxy.*'],
      connectionPins: { 'image.draw': ['C7'] },
    },
    {
      registry: ctx.registry,
      readConnectionScope,
      toolGroups: { ownerName: 'Robin', serverDescriptions: {} },
    },
    true,
  );

  expect({
    names: listing.tools.filter((tool) => tool.isDeferred).map((tool) => tool.name),
    groups: listing.groups,
  }).toStrictEqual({
    names: [
      'mcp__nixie__phone_send',
      'mcp__nixie__phone_read',
      'mcp__nixie__boxxy_Open',
      'mcp__nixie__boxxy_close',
    ],
    groups: [
      { id: 'phone', text: 'your own number, to read and send texts.' },
      { id: 'boxxy', text: '2 tools' },
    ],
  });

  expect(readConnectionScope).toHaveBeenCalledTimes(1);
});

test('it keeps owner text and server descriptions and defers even a served tool marked loaded', async () => {
  const ctx = setupTest();

  const listing = await readStepToolDeclarations(
    { tools: ['gmail.read', 'tracker.*'] },
    {
      registry: ctx.registry,
      toolGroups: { ownerName: 'Robin', serverDescriptions: { tracker: 'issues and releases' } },
    },
    true,
  );

  expect(listing.groups).toStrictEqual([
    { id: 'google', text: "Robin's Gmail, Calendar and Drive." },
    { id: 'tracker', text: 'issues and releases' },
  ]);
});

test('it lists no search tool to an older guest, even from a run that lists it', async () => {
  const ctx = setupTest();

  const listing = await readToolDeclarations(
    { tools: ['beds.read', 'tool.search'] },
    { registry: ctx.registry },
  );

  expect(listing.declarations.map((declaration) => declaration.name)).toStrictEqual(['beds.read']);
});
