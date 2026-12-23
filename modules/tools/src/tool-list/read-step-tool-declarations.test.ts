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

  expect(listing).toStrictEqual({
    tools: [
      {
        name: 'mcp__nixie__beds_read',
        description: 'Reads one bed.',
        inputSchema: {
          type: 'object',
          properties: {
            bed: {
              type: 'integer',
              minimum: -9_007_199_254_740_991,
              maximum: 9_007_199_254_740_991,
            },
          },
          required: ['bed'],
          additionalProperties: false,
        },
      },
      {
        name: 'mcp__nixie__seeds_order',
        description: 'Orders seeds.',
        inputSchema: {
          type: 'object',
          properties: {
            packets: {
              type: 'integer',
              minimum: -9_007_199_254_740_991,
              maximum: 9_007_199_254_740_991,
            },
          },
          required: ['packets'],
          additionalProperties: false,
        },
        isDeferred: true,
      },
      {
        name: 'mcp__nixie__tool_search',
        description: expect.any(String),
        inputSchema: expect.objectContaining({ type: 'object' }),
      },
    ],
    groups: undefined,
  });
});

test('it flags no tool and offers no search tool when tool search is off', async () => {
  const ctx = setupTest();

  const listing = await readStepToolDeclarations(
    { tools: ['beds.read', 'seeds.order', 'tool.search'] },
    { registry: ctx.registry, toolGroups: { ownerName: 'Robin', serverDescriptions: {} } },
    false,
  );

  expect(listing).toStrictEqual({
    tools: [
      {
        name: 'mcp__nixie__beds_read',
        description: 'Reads one bed.',
        inputSchema: {
          type: 'object',
          properties: {
            bed: {
              type: 'integer',
              minimum: -9_007_199_254_740_991,
              maximum: 9_007_199_254_740_991,
            },
          },
          required: ['bed'],
          additionalProperties: false,
        },
      },
      {
        name: 'mcp__nixie__seeds_order',
        description: 'Orders seeds.',
        inputSchema: {
          type: 'object',
          properties: {
            packets: {
              type: 'integer',
              minimum: -9_007_199_254_740_991,
              maximum: 9_007_199_254_740_991,
            },
          },
          required: ['packets'],
          additionalProperties: false,
        },
      },
    ],
    groups: undefined,
  });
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

  expect(listing).toStrictEqual({
    tools: [
      {
        name: 'mcp__nixie__memory_recall',
        description: expect.any(String),
        inputSchema: expect.objectContaining({ type: 'object' }),
      },
      {
        name: 'mcp__nixie__phone_send',
        description: expect.any(String),
        inputSchema: expect.objectContaining({ type: 'object' }),
        isDeferred: true,
      },
      {
        name: 'mcp__nixie__phone_read',
        description: expect.any(String),
        inputSchema: expect.objectContaining({ type: 'object' }),
        isDeferred: true,
      },
      {
        name: 'mcp__nixie__boxxy_Open',
        description: expect.any(String),
        inputSchema: expect.objectContaining({ type: 'object' }),
        isDeferred: true,
      },
      {
        name: 'mcp__nixie__boxxy_close',
        description: expect.any(String),
        inputSchema: expect.objectContaining({ type: 'object' }),
        isDeferred: true,
      },
      {
        name: 'mcp__nixie__tool_search',
        description: expect.any(String),
        inputSchema: expect.objectContaining({ type: 'object' }),
      },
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

  expect(listing).toStrictEqual({
    tools: [
      {
        name: 'mcp__nixie__gmail_read',
        description: expect.any(String),
        inputSchema: expect.objectContaining({ type: 'object' }),
        isDeferred: true,
      },
      {
        name: 'mcp__nixie__tracker_open',
        description: expect.any(String),
        inputSchema: expect.objectContaining({ type: 'object' }),
        isDeferred: true,
      },
      {
        name: 'mcp__nixie__tool_search',
        description: expect.any(String),
        inputSchema: expect.objectContaining({ type: 'object' }),
      },
    ],
    groups: [
      { id: 'google', text: "Robin's Gmail, Calendar and Drive." },
      { id: 'tracker', text: 'issues and releases' },
    ],
  });
});

test('it lists no search tool to an older guest, even from a run that lists it', async () => {
  const ctx = setupTest();

  const listing = await readToolDeclarations(
    { tools: ['beds.read', 'tool.search'] },
    { registry: ctx.registry },
  );

  expect(listing).toStrictEqual({
    declarations: [
      {
        name: 'beds.read',
        description: 'Reads one bed.',
        inputSchema: {
          type: 'object',
          properties: {
            bed: {
              type: 'integer',
              minimum: -9_007_199_254_740_991,
              maximum: 9_007_199_254_740_991,
            },
          },
          required: ['bed'],
          additionalProperties: false,
        },
      },
    ],
    serverIDs: ['boxxy', 'boxxy2', 'call', 'tracker'],
  });
});
