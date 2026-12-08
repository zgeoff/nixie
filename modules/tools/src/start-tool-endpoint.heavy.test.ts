import { expect, mock, onTestFinished, test } from 'bun:test';
import { join } from 'node:path';
import type { JSONObject } from '@heynixie/log/records';
import { readRecords } from '@heynixie/log/records';
import type { LogFields, LogLevel } from '@heynixie/logger';
import { buildActionHash } from '@heynixie/policy/action';
import { readStarterDecisionPoint } from '@heynixie/policy/test-utils';
import { buildToolRegistry } from './build-tool-registry';
import type { ToolGroupContext } from './deferral/types';
import { startToolEndpoint } from './start-tool-endpoint';
import { buildMockJsonToolDefinition } from './test-utils/build-mock-json-tool-definition';
import { buildServerToolSource } from './test-utils/build-server-tool-source';
import { setupTestLog } from './test-utils/setup-test-log';
import { startRunClient } from './test-utils/start-run-client';
import { testToolTextValues } from './test-utils/test-tool-text-values';
import type { JsonToolDefinition, ToolContext, ToolSource } from './types';

interface SetupConfig {
  readonly tools: readonly JsonToolDefinition[];
  readonly heldBack?: readonly string[];
  readonly liveConnections?: readonly string[];
  readonly sources?: readonly ToolSource[];
  readonly toolGroups?: ToolGroupContext;
}

async function setupTest(config: SetupConfig) {
  const testLog = await setupTestLog();

  const server = buildServerToolSource([
    'boxxy.item_get',
    'boxxy.item_list',
    'boxxy2.other',
    'call.hang_up',
  ]);

  const registry = buildToolRegistry(config.tools, testToolTextValues, [
    ...(config.sources ?? []),
    server.source,
  ]);

  const heldBack = { names: config.heldBack ?? [] };

  const logLines: { event: string; fields: LogFields | undefined; level: LogLevel | undefined }[] =
    [];

  const endpoint = await startToolEndpoint({
    logger: (event, fields, level) => {
      logLines.push({ event, fields, level });
    },
    socketDir: join(testLog.dataDir, 'tools'),
    readConnectionScope: () =>
      Promise.resolve({
        heldBack: heldBack.names,
        connections: (config.liveConnections ?? []).map((connection, index) => ({
          connection,
          label: `Label ${index + 1}`,
          account: `account${index + 1}@example.org`,
        })),
      }),
    registry,
    ...(config.toolGroups === undefined ? {} : { toolGroups: config.toolGroups }),
    decide: readStarterDecisionPoint(
      (tool) => registry.findTool(tool)?.definition.declaration ?? null,
    ),
    log: testLog.log,
    definitions: () => ({ snapshotHash: 'sha256:test' }),

    queue: {
      enqueue: mock(),
      readOpenRepeat: mock(() => Promise.resolve(null)),
      readOpenAsk: mock(() => Promise.resolve(null)),
      waitForOutcome: mock(),
    },
  });

  onTestFinished(() => endpoint.stop());

  return {
    endpoint,
    log: testLog.log,
    dataDir: testLog.dataDir,
    logLines,
    heldBack,
    server,
    startServerRun: (tools: readonly string[]) =>
      endpoint.startRun({
        toolUseMetaKey: null,
        runID: 'run-1',
        thread: 'task-1',
        logThread: 'task-1',
        tools,
        model: { model: 'model-a', profile: 'chat-direct' },
      }),
  };
}

test('it lists and runs a tool that the run names by its SDK name under the registered name', async () => {
  const ctx = await setupTest({
    tools: [buildMockJsonToolDefinition({ name: 'notes.read' })],
  });

  const run = await ctx.endpoint.startRun({
    toolUseMetaKey: null,
    runID: 'run-1',
    thread: 'task-1',
    logThread: 'task-1',
    tools: ['mcp__nixie__notes_read'],
    model: { model: 'model-a', profile: 'chat-direct' },
  });

  const client = await startRunClient(run);
  const listed = await client.listTools();
  const result = await client.callTool({ name: 'notes.read', arguments: { query: 'milk' } });

  expect(listed.tools.map((tool) => tool.name)).toStrictEqual(['notes.read']);
  expect(result.structuredContent).toStrictEqual({ text: 'a note' });
});

test('it lets a source ready the tools a run names before it reads the run its tool list', async () => {
  const tool = buildToolRegistry(
    [buildMockJsonToolDefinition({ name: 'notes.read' })],
    testToolTextValues,
  ).findTool('notes.read');

  const asked: string[] = [];
  const state = { isReady: false };

  const source: ToolSource = {
    toolNames: () => (state.isReady ? ['notes.read'] : []),
    findTool: () => (state.isReady ? tool : null),
    prepareTaskRun: (names) => {
      asked.push(...names);

      state.isReady = true;

      return Promise.resolve();
    },
  };

  const ctx = await setupTest({ tools: [], sources: [source] });

  const run = await ctx.endpoint.startRun({
    toolUseMetaKey: null,
    runID: 'run-1',
    thread: 'task-1',
    logThread: 'task-1',
    tools: ['notes.read'],
    model: { model: 'model-a', profile: 'chat-direct' },
  });

  const client = await startRunClient(run);
  const listed = await client.listTools();

  expect([asked, listed.tools.map((listedTool) => listedTool.name)]).toStrictEqual([
    ['notes.read'],
    ['notes.read'],
  ]);
});

test('it leaves out of a run the tools that are held back, and lists the others', async () => {
  const ctx = await setupTest({
    tools: [
      buildMockJsonToolDefinition({ name: 'notes.read' }),
      buildMockJsonToolDefinition({ name: 'stub.read_mail' }),
    ],
    heldBack: ['stub.read_mail'],
  });

  const run = await ctx.endpoint.startRun({
    toolUseMetaKey: null,
    runID: 'run-1',
    thread: 'task-1',
    logThread: 'task-1',
    tools: ['mcp__nixie__notes_read', 'mcp__nixie__stub_read_mail'],
    model: { model: 'model-a', profile: 'chat-direct' },
  });

  const client = await startRunClient(run);
  const listed = await client.listTools();

  expect(listed.tools.map((tool) => tool.name)).toStrictEqual(['notes.read']);
});

test('it lists a tool again once its scope returns, in a run that started while it was held back', async () => {
  const ctx = await setupTest({
    tools: [buildMockJsonToolDefinition({ name: 'stub.read_mail' })],
    heldBack: ['stub.read_mail'],
  });

  const run = await ctx.endpoint.startRun({
    toolUseMetaKey: null,
    runID: 'run-1',
    thread: 'task-1',
    logThread: 'task-1',
    tools: ['mcp__nixie__stub_read_mail'],
    model: { model: 'model-a', profile: 'chat-direct' },
  });

  const client = await startRunClient(run);
  const before = await client.listTools();

  ctx.heldBack.names = [];

  const after = await client.listTools();

  expect([
    before.tools.map((tool) => tool.name),
    after.tools.map((tool) => tool.name),
  ]).toStrictEqual([[], ['stub.read_mail']]);
});

test('it lists no tool whose pins all name forgotten connections', async () => {
  const ctx = await setupTest({
    tools: [
      buildMockJsonToolDefinition({ name: 'notes.read' }),
      buildMockJsonToolDefinition({ name: 'stub.read_mail' }),
    ],
    liveConnections: ['p8d2v6n4rc'],
  });

  const run = await ctx.endpoint.startRun({
    toolUseMetaKey: null,
    runID: 'run-1',
    thread: 'task-1',
    logThread: 'task-1',
    tools: ['notes.read', 'stub.read_mail'],
    connectionPins: { 'stub.read_mail': ['k3x9m2p7qa'] },
    model: { model: 'model-a', profile: 'chat-direct' },
  });

  const client = await startRunClient(run);
  const listed = await client.listTools();
  const called = await client.callTool({ name: 'stub.read_mail', arguments: { query: 'milk' } });

  expect([listed.tools.map((tool) => tool.name), called.isError]).toStrictEqual([
    ['notes.read'],
    true,
  ]);
});

test('it denies at stage 2 a call of a job-defining tool that pins a connection the run may not use for that tool', async () => {
  const defined: JSONObject[] = [];

  const ctx = await setupTest({
    tools: [
      buildMockJsonToolDefinition({ name: 'stub.read_mail' }),
      buildMockJsonToolDefinition({
        name: 'stub.define',
        definesJob: true,
        input: { properties: { connections: { type: 'object' } } },
        declaration: { effects: ['read'] },
        run: (call) => {
          defined.push(call.input);

          return Promise.resolve({ status: 'ok', result: { text: 'defined' } });
        },
      }),
    ],
    liveConnections: ['k3x9m2p7qa', 'p8d2v6n4rc'],
  });

  const run = await ctx.endpoint.startRun({
    toolUseMetaKey: null,
    runID: 'run-1',
    thread: 'task-1',
    logThread: 'task-1',
    tools: ['stub.read_mail', 'stub.define'],
    connectionPins: { 'stub.read_mail': ['k3x9m2p7qa'] },
    model: { model: 'model-a', profile: 'chat-direct' },
  });

  const client = await startRunClient(run);

  const wider = await client.callTool({
    name: 'stub.define',
    arguments: { query: 'job', connections: { 'stub.read_mail': ['p8d2v6n4rc'] } },
  });

  const same = await client.callTool({
    name: 'stub.define',
    arguments: { query: 'job', connections: { 'stub.read_mail': ['k3x9m2p7qa'] } },
  });

  expect([
    wider.isError,
    JSON.stringify(wider.content),
    same.isError === true,
    defined,
  ]).toStrictEqual([
    true,
    expect.stringContaining('cannot define a job'),
    false,
    [{ query: 'job', connections: { 'stub.read_mail': ['k3x9m2p7qa'] } }],
  ]);
});

test('it lists a tool pinned to one live connection without the connection argument', async () => {
  const ctx = await setupTest({
    tools: [
      buildMockJsonToolDefinition({
        name: 'stub.read_mail',
        input: { properties: { connection: { type: 'string' } } },
      }),
    ],
    liveConnections: ['k3x9m2p7qa', 'p8d2v6n4rc'],
  });

  const run = await ctx.endpoint.startRun({
    toolUseMetaKey: null,
    runID: 'run-1',
    thread: 'task-1',
    logThread: 'task-1',
    tools: ['stub.read_mail'],
    connectionPins: { 'stub.read_mail': ['k3x9m2p7qa'] },
    model: { model: 'model-a', profile: 'chat-direct' },
  });

  const client = await startRunClient(run);
  const listed = await client.listTools();

  expect(Object.keys(listed.tools[0]?.inputSchema.properties ?? {})).toStrictEqual(['query']);
});

test('it lists the pinned connections with their labels and requires the argument of a tool pinned to two', async () => {
  const ctx = await setupTest({
    tools: [
      buildMockJsonToolDefinition({
        name: 'stub.read_mail',
        input: { properties: { connection: { type: 'string' } } },
      }),
    ],
    liveConnections: ['k3x9m2p7qa', 'p8d2v6n4rc'],
  });

  const run = await ctx.endpoint.startRun({
    toolUseMetaKey: null,
    runID: 'run-1',
    thread: 'task-1',
    logThread: 'task-1',
    tools: ['stub.read_mail'],
    connectionPins: { 'stub.read_mail': ['k3x9m2p7qa', 'p8d2v6n4rc'] },
    model: { model: 'model-a', profile: 'chat-direct' },
  });

  const client = await startRunClient(run);
  const listed = await client.listTools();

  expect(listed.tools[0]?.inputSchema).toMatchObject({
    properties: {
      connection: {
        oneOf: [
          { const: 'k3x9m2p7qa', description: 'Label 1: account1@example.org' },
          { const: 'p8d2v6n4rc', description: 'Label 2: account2@example.org' },
        ],
      },
    },
    required: expect.arrayContaining(['connection']),
  });
});

test('it gives a tool the connections its run pins it to when the call resolves its input', async () => {
  const seen: { pinned: readonly string[] | undefined }[] = [];

  const ctx = await setupTest({
    tools: [
      buildMockJsonToolDefinition({
        name: 'stub.read_mail',
        resolveInput: (input, context) => {
          seen.push({ pinned: context.pinned });

          return Promise.resolve({ status: 'ok', input });
        },
      }),
    ],
    liveConnections: ['k3x9m2p7qa'],
  });

  const run = await ctx.endpoint.startRun({
    toolUseMetaKey: null,
    runID: 'run-1',
    thread: 'task-1',
    logThread: 'task-1',
    tools: ['mcp__nixie__stub_read_mail'],
    connectionPins: { 'stub.read_mail': ['k3x9m2p7qa'] },
    model: { model: 'model-a', profile: 'chat-direct' },
  });

  const client = await startRunClient(run);

  await client.callTool({ name: 'stub.read_mail', arguments: { query: 'milk' } });

  expect(seen).toStrictEqual([{ pinned: ['k3x9m2p7qa'] }]);
});

test('it lists the pinned connections of a tool with their labels, and never a live connection outside its pins', async () => {
  const ctx = await setupTest({
    tools: [
      buildMockJsonToolDefinition({
        name: 'stub.read_mail',
        input: { properties: { connection: { type: 'string' } } },
      }),
    ],
    liveConnections: ['k3x9m2p7qa', 'p8d2v6n4rc', 'z1z1z1z1z1'],
  });

  const run = await ctx.endpoint.startRun({
    toolUseMetaKey: null,
    runID: 'run-1',
    thread: 'task-1',
    logThread: 'task-1',
    tools: ['stub.read_mail'],
    connectionPins: { 'stub.read_mail': ['k3x9m2p7qa', 'p8d2v6n4rc'] },
    model: { model: 'model-a', profile: 'chat-direct' },
  });

  const client = await startRunClient(run);
  const listed = await client.listTools();

  expect(listed.tools[0]?.inputSchema.properties?.['connection']).toStrictEqual({
    oneOf: [
      { const: 'k3x9m2p7qa', description: 'Label 1: account1@example.org' },
      { const: 'p8d2v6n4rc', description: 'Label 2: account2@example.org' },
    ],
  });
});

test('it lists a tool without the connection argument once only one of its pinned connections is live', async () => {
  const ctx = await setupTest({
    tools: [
      buildMockJsonToolDefinition({
        name: 'stub.read_mail',
        input: { properties: { connection: { type: 'string' } } },
      }),
    ],
    liveConnections: ['k3x9m2p7qa'],
  });

  const run = await ctx.endpoint.startRun({
    toolUseMetaKey: null,
    runID: 'run-1',
    thread: 'task-1',
    logThread: 'task-1',
    tools: ['stub.read_mail'],
    connectionPins: { 'stub.read_mail': ['k3x9m2p7qa', 'p8d2v6n4rc'] },
    model: { model: 'model-a', profile: 'chat-direct' },
  });

  const client = await startRunClient(run);
  const listed = await client.listTools();

  expect(Object.keys(listed.tools[0]?.inputSchema.properties ?? {})).toStrictEqual(['query']);
});

test('it denies at stage 2 a call that names a connection outside the pins of its run, even for a live one, and reads and runs nothing for it', async () => {
  const searched: JSONObject[] = [];
  const prepared: JSONObject[] = [];

  const ctx = await setupTest({
    tools: [
      buildMockJsonToolDefinition({
        name: 'stub.read_mail',
        input: { properties: { connection: { type: 'string' } } },
        prepare: (input) => {
          prepared.push(input);

          return Promise.resolve({ destinations: [] });
        },
        run: (call) => {
          searched.push(call.input);

          return Promise.resolve({ status: 'ok', result: { text: 'found' } });
        },
      }),
    ],
    liveConnections: ['k3x9m2p7qa', 'p8d2v6n4rc', 'z1z1z1z1z1'],
  });

  const run = await ctx.endpoint.startRun({
    toolUseMetaKey: null,
    runID: 'run-1',
    thread: 'task-1',
    logThread: 'task-1',
    tools: ['stub.read_mail'],
    connectionPins: { 'stub.read_mail': ['k3x9m2p7qa', 'p8d2v6n4rc'] },
    model: { model: 'model-a', profile: 'chat-direct' },
  });

  const client = await startRunClient(run);

  const outside = await client.callTool({
    name: 'stub.read_mail',
    arguments: { query: 'tide', connection: 'z1z1z1z1z1' },
  });

  const inside = await client.callTool({
    name: 'stub.read_mail',
    arguments: { query: 'tide', connection: 'p8d2v6n4rc' },
  });

  expect([
    outside.isError,
    JSON.stringify(outside.content),
    inside.isError === true,
    searched,
    prepared,
  ]).toStrictEqual([
    true,
    expect.stringContaining('The connection z1z1z1z1z1 is not on this run'),
    false,
    [{ query: 'tide', connection: 'p8d2v6n4rc' }],
    [{ query: 'tide', connection: 'p8d2v6n4rc' }],
  ]);
});

test('it leaves a call alone whose connections input belongs to a tool that saves no job', async () => {
  const ctx = await setupTest({
    tools: [
      buildMockJsonToolDefinition({ name: 'stub.read_mail' }),
      buildMockJsonToolDefinition({
        name: 'stub.settings',
        input: { properties: { connections: { type: 'object' } } },
      }),
    ],
    liveConnections: ['k3x9m2p7qa', 'p8d2v6n4rc'],
  });

  const run = await ctx.endpoint.startRun({
    toolUseMetaKey: null,
    runID: 'run-1',
    thread: 'task-1',
    logThread: 'task-1',
    tools: ['stub.read_mail', 'stub.settings'],
    connectionPins: { 'stub.read_mail': ['k3x9m2p7qa'] },
    model: { model: 'model-a', profile: 'chat-direct' },
  });

  const client = await startRunClient(run);

  const settled = await client.callTool({
    name: 'stub.settings',
    arguments: { query: 'sync', connections: { 'stub.read_mail': ['p8d2v6n4rc'] } },
  });

  expect(settled.isError === true).toBe(false);
});

test('it refuses a call to a tool that is held back when the call arrives', async () => {
  const ctx = await setupTest({
    tools: [buildMockJsonToolDefinition({ name: 'stub.read_mail' })],
  });

  const run = await ctx.endpoint.startRun({
    toolUseMetaKey: null,
    runID: 'run-1',
    thread: 'task-1',
    logThread: 'task-1',
    tools: ['mcp__nixie__stub_read_mail'],
    model: { model: 'model-a', profile: 'chat-direct' },
  });

  const client = await startRunClient(run);

  ctx.heldBack.names = ['stub.read_mail'];

  const result = await client.callTool({ name: 'stub.read_mail', arguments: { query: 'milk' } });

  expect(result.isError).toBe(true);
});

test('it warns once for each tool of a run that no registered tool answers', async () => {
  const ctx = await setupTest({ tools: [buildMockJsonToolDefinition({ name: 'notes.read' })] });

  await ctx.endpoint.startRun({
    toolUseMetaKey: null,
    runID: 'run-1',
    thread: 'task-1',
    logThread: 'task-1',
    tools: ['notes.read', 'mcp__nixie__pond_drain', 'kettle.boil'],
    model: { model: 'model-a', profile: 'chat-direct' },
  });

  expect(ctx.logLines).toStrictEqual([
    {
      event: 'tools.run_tool_unknown',
      fields: { runID: 'run-1', tool: 'mcp__nixie__pond_drain' },
      level: 'warn',
    },
    {
      event: 'tools.run_tool_unknown',
      fields: { runID: 'run-1', tool: 'kettle.boil' },
      level: 'warn',
    },
  ]);
});

test("it lists only the run's tools, each with its name, description, input schema and deferral alone", async () => {
  const ctx = await setupTest({
    tools: [
      buildMockJsonToolDefinition({ name: 'notes_read', description: 'Read one of your notes.' }),
      buildMockJsonToolDefinition({ name: 'notes_search', description: 'Search your notes.' }),
    ],
  });

  const run = await ctx.endpoint.startRun({
    toolUseMetaKey: null,
    runID: 'run-1',
    thread: 'task-1',
    logThread: 'task-1',
    tools: ['notes_read'],
    model: { model: 'model-a', profile: 'chat-direct' },
  });

  const client = await startRunClient(run);
  const listed = await client.listTools();

  expect(listed.tools).toStrictEqual([
    {
      name: 'notes_read',
      description: 'Read one of your notes.',
      inputSchema: {
        type: 'object',
        properties: { query: { type: 'string' } },
        required: ['query'],
        additionalProperties: false,
      },
      _meta: { 'anthropic/alwaysLoad': false },
    },
  ]);
});

test('it denies a registered tool missing from the run list at the scope stage when the model calls it directly', async () => {
  const ctx = await setupTest({
    tools: [
      buildMockJsonToolDefinition({ name: 'notes_read' }),
      buildMockJsonToolDefinition({ name: 'notes_search' }),
    ],
  });

  const run = await ctx.endpoint.startRun({
    toolUseMetaKey: null,
    runID: 'run-1',
    thread: 'task-1',
    logThread: 'task-1',
    tools: ['notes_read'],
    model: { model: 'model-a', profile: 'chat-direct' },
  });

  const client = await startRunClient(run);
  const result = await client.callTool({ name: 'notes_search', arguments: { query: 'milk' } });
  const entries = await readRecords(ctx.log, { afterSequence: 0 });

  expect(result).toMatchObject({
    content: [
      { type: 'text', text: "denied: The tool notes_search is not on this run's tool list." },
    ],
    isError: true,
  });

  expect(entries[0]?.record.decision).toMatchObject({ outcome: 'deny', stage: 2, rule: null });
});

test("it records the tool-use ID that the call carries under the run's _meta key", async () => {
  const ctx = await setupTest({ tools: [buildMockJsonToolDefinition({ name: 'notes_read' })] });

  const run = await ctx.endpoint.startRun({
    runID: 'run-1',
    toolUseMetaKey: 'example/toolUseId',
    thread: 'task-1',
    logThread: 'task-1',
    tools: ['notes_read'],
    model: { model: 'model-a', profile: 'chat-direct' },
  });

  const client = await startRunClient(run);

  await client.callTool({
    name: 'notes_read',
    arguments: { query: 'milk' },
    _meta: { 'example/toolUseId': 'toolu_b44b20cd', 'claudecode/toolUseId': 'toolu_c55c31de' },
  });

  const entries = await readRecords(ctx.log, { afterSequence: 0 });

  expect(
    entries.map((entry) => [entry.record.kind, entry.record.payload['toolUseID']]),
  ).toStrictEqual([
    ['tool_called', 'toolu_b44b20cd'],
    ['tool_result', 'toolu_b44b20cd'],
  ]);
});

test('it records no tool-use ID for a run whose guest sends none', async () => {
  const ctx = await setupTest({ tools: [buildMockJsonToolDefinition({ name: 'notes_read' })] });

  const run = await ctx.endpoint.startRun({
    runID: 'run-1',
    toolUseMetaKey: null,
    thread: 'task-1',
    logThread: 'task-1',
    tools: ['notes_read'],
    model: { model: 'model-a', profile: 'chat-direct' },
  });

  const client = await startRunClient(run);

  await client.callTool({
    name: 'notes_read',
    arguments: { query: 'milk' },
    _meta: { 'example/toolUseId': 'toolu_b44b20cd', 'claudecode/toolUseId': 'toolu_c55c31de' },
  });

  const entries = await readRecords(ctx.log, { afterSequence: 0 });

  expect(
    entries.map((entry) => [entry.record.kind, entry.record.payload['toolUseID']]),
  ).toStrictEqual([
    ['tool_called', null],
    ['tool_result', null],
  ]);
});

test('it returns a typed result to the client as structured content with no text block', async () => {
  const ctx = await setupTest({ tools: [buildMockJsonToolDefinition({ name: 'notes_read' })] });

  const run = await ctx.endpoint.startRun({
    toolUseMetaKey: null,
    runID: 'run-1',
    thread: 'task-1',
    logThread: 'task-1',
    tools: ['notes_read'],
    model: { model: 'model-a', profile: 'chat-direct' },
  });

  const client = await startRunClient(run);
  const result = await client.callTool({ name: 'notes_read', arguments: { query: 'milk' } });

  expect(result).toMatchObject({ content: [], structuredContent: { text: 'a note' } });
});

test('it refuses a request with no bearer token', async () => {
  const ctx = await setupTest({ tools: [buildMockJsonToolDefinition({ name: 'notes_read' })] });

  const run = await ctx.endpoint.startRun({
    toolUseMetaKey: null,
    runID: 'run-1',
    thread: 'task-1',
    logThread: 'task-1',
    tools: ['notes_read'],
    model: { model: 'model-a', profile: 'chat-direct' },
  });

  const response = await Bun.fetch('http://localhost/mcp', {
    method: 'POST',
    unix: run.socketPath,
    headers: { 'content-type': 'application/json' },
    body: '{}',
  });

  expect(response.status).toBe(401);
});

test("it refuses another run's token on this run's socket", async () => {
  const ctx = await setupTest({ tools: [buildMockJsonToolDefinition({ name: 'notes_read' })] });

  const runA = await ctx.endpoint.startRun({
    toolUseMetaKey: null,
    runID: 'run-a',
    thread: 'task-a',
    logThread: 'task-a',
    tools: ['notes_read'],
    model: { model: 'model-a', profile: 'chat-direct' },
  });

  const runB = await ctx.endpoint.startRun({
    toolUseMetaKey: null,
    runID: 'run-b',
    thread: 'task-b',
    logThread: 'task-b',
    tools: ['notes_read'],
    model: { model: 'model-a', profile: 'chat-direct' },
  });

  const response = await Bun.fetch('http://localhost/mcp', {
    method: 'POST',
    unix: runB.socketPath,
    headers: { authorization: `Bearer ${runA.token}`, 'content-type': 'application/json' },
    body: '{}',
  });

  expect(response.status).toBe(401);
});

test('it revokes the run token when the run ends, so a restarted run refuses the old token', async () => {
  const ctx = await setupTest({ tools: [buildMockJsonToolDefinition({ name: 'notes_read' })] });

  const ended = await ctx.endpoint.startRun({
    toolUseMetaKey: null,
    runID: 'run-1',
    thread: 'task-1',
    logThread: 'task-1',
    tools: ['notes_read'],
    model: { model: 'model-a', profile: 'chat-direct' },
  });

  await ended.stop();

  const restarted = await ctx.endpoint.startRun({
    toolUseMetaKey: null,
    runID: 'run-1',
    thread: 'task-1',
    logThread: 'task-1',
    tools: ['notes_read'],
    model: { model: 'model-a', profile: 'chat-direct' },
  });

  const response = await Bun.fetch('http://localhost/mcp', {
    method: 'POST',
    unix: restarted.socketPath,
    headers: { authorization: `Bearer ${ended.token}`, 'content-type': 'application/json' },
    body: '{}',
  });

  expect(restarted.token).not.toBe(ended.token);
  expect(response.status).toBe(401);
});

test('it hands each call the run identity of the step whose token the call carries', async () => {
  const run = mock(() => Promise.resolve({ status: 'ok' as const, result: { text: 'a note' } }));

  const ctx = await setupTest({
    tools: [buildMockJsonToolDefinition({ name: 'notes_read', run })],
  });

  const endpoint = await ctx.endpoint.startRun({
    toolUseMetaKey: null,
    runID: 'run-1',
    thread: 'task-1',
    logThread: 'task-1',
    tools: ['notes_read'],
    model: { model: 'model-a', profile: 'chat-direct' },
  });

  const step = endpoint.startStep('task-1:3@2');

  const client = await startRunClient(endpoint, step.token);

  await client.callTool({ name: 'notes_read', arguments: { query: 'milk' } });

  expect(run).toHaveBeenCalledExactlyOnceWith(expect.anything(), {
    run: {
      runID: 'run-1',
      thread: 'task-1',
      logThread: 'task-1',
      tools: ['notes_read'],
      model: { model: 'model-a', profile: 'chat-direct' },
      stepRunID: 'task-1:3@2',
    },
    callSequence: expect.toBePositive(),
  });
});

test('it hands each call the session its step token names', async () => {
  const run = mock(() => Promise.resolve({ status: 'ok' as const, result: { text: 'a note' } }));

  const ctx = await setupTest({
    tools: [buildMockJsonToolDefinition({ name: 'notes_read', run })],
  });

  const endpoint = await ctx.endpoint.startRun({
    toolUseMetaKey: null,
    runID: 'run-1',
    thread: 'task-1',
    logThread: 'task-1',
    tools: ['notes_read'],
    model: { model: 'model-a', profile: 'chat-direct' },
  });

  const step = endpoint.startStep('task-1:3@2', { key: 'session-a', invalidatedThrough: 12 });

  const client = await startRunClient(endpoint, step.token);

  await client.callTool({ name: 'notes_read', arguments: { query: 'milk' } });

  expect(run).toHaveBeenCalledExactlyOnceWith(expect.anything(), {
    run: {
      runID: 'run-1',
      thread: 'task-1',
      logThread: 'task-1',
      tools: ['notes_read'],
      model: { model: 'model-a', profile: 'chat-direct' },
      stepRunID: 'task-1:3@2',
      session: { key: 'session-a', invalidatedThrough: 12 },
    },
    callSequence: expect.toBePositive(),
  });
});

test('it hands a call under the run token no step run identity', async () => {
  const run = mock(() => Promise.resolve({ status: 'ok' as const, result: { text: 'a note' } }));

  const ctx = await setupTest({
    tools: [buildMockJsonToolDefinition({ name: 'notes_read', run })],
  });

  const endpoint = await ctx.endpoint.startRun({
    toolUseMetaKey: null,
    runID: 'run-1',
    thread: 'task-1',
    logThread: 'task-1',
    tools: ['notes_read'],
    model: { model: 'model-a', profile: 'chat-direct' },
  });

  endpoint.startStep('task-1:3@2');

  const client = await startRunClient(endpoint);

  await client.callTool({ name: 'notes_read', arguments: { query: 'milk' } });

  expect(run).toHaveBeenCalledExactlyOnceWith(expect.anything(), {
    run: {
      runID: 'run-1',
      thread: 'task-1',
      logThread: 'task-1',
      tools: ['notes_read'],
      model: { model: 'model-a', profile: 'chat-direct' },
    },
    callSequence: expect.toBePositive(),
  });
});

test('it refuses a step token once its step stops', async () => {
  const ctx = await setupTest({ tools: [buildMockJsonToolDefinition({ name: 'notes_read' })] });

  const endpoint = await ctx.endpoint.startRun({
    toolUseMetaKey: null,
    runID: 'run-1',
    thread: 'task-1',
    logThread: 'task-1',
    tools: ['notes_read'],
    model: { model: 'model-a', profile: 'chat-direct' },
  });

  const step = endpoint.startStep('task-1:3@2');

  await step.stop();

  const response = await Bun.fetch('http://localhost/mcp', {
    method: 'POST',
    unix: endpoint.socketPath,
    headers: { authorization: `Bearer ${step.token}`, 'content-type': 'application/json' },
    body: '{}',
  });

  expect(response.status).toBe(401);
});

test('it keeps the run token when a step stops', async () => {
  const ctx = await setupTest({ tools: [buildMockJsonToolDefinition({ name: 'notes_read' })] });

  const endpoint = await ctx.endpoint.startRun({
    toolUseMetaKey: null,
    runID: 'run-1',
    thread: 'task-1',
    logThread: 'task-1',
    tools: ['notes_read'],
    model: { model: 'model-a', profile: 'chat-direct' },
  });

  const step = endpoint.startStep('task-1:3@2');

  await step.stop();

  const client = await startRunClient(endpoint);
  const listed = await client.listTools();

  expect(listed).toMatchObject({ tools: [{ name: 'notes_read' }] });
});

test("it keeps another step's token when one step stops", async () => {
  const ctx = await setupTest({ tools: [buildMockJsonToolDefinition({ name: 'notes_read' })] });

  const endpoint = await ctx.endpoint.startRun({
    toolUseMetaKey: null,
    runID: 'run-1',
    thread: 'task-1',
    logThread: 'task-1',
    tools: ['notes_read'],
    model: { model: 'model-a', profile: 'chat-direct' },
  });

  const stopped = endpoint.startStep('task-1:3@2');
  const running = endpoint.startStep('task-1:3@3');

  await stopped.stop();

  const client = await startRunClient(endpoint, running.token);
  const listed = await client.listTools();

  expect(listed).toMatchObject({ tools: [{ name: 'notes_read' }] });
});

test('it stops listening on the run socket when the run ends', async () => {
  const ctx = await setupTest({ tools: [buildMockJsonToolDefinition({ name: 'notes_read' })] });

  const run = await ctx.endpoint.startRun({
    toolUseMetaKey: null,
    runID: 'run-1',
    thread: 'task-1',
    logThread: 'task-1',
    tools: ['notes_read'],
    model: { model: 'model-a', profile: 'chat-direct' },
  });

  await run.stop();

  expect(
    Bun.fetch('http://localhost/mcp', {
      method: 'POST',
      unix: run.socketPath,
      headers: { authorization: `Bearer ${run.token}` },
    }),
  ).rejects.toThrow();
});

test('it refuses a second endpoint for a run that has one', async () => {
  const ctx = await setupTest({ tools: [buildMockJsonToolDefinition({ name: 'notes_read' })] });

  await ctx.endpoint.startRun({
    toolUseMetaKey: null,
    runID: 'run-1',
    thread: 'task-1',
    logThread: 'task-1',
    tools: ['notes_read'],
    model: { model: 'model-a', profile: 'chat-direct' },
  });

  expect(
    ctx.endpoint.startRun({
      toolUseMetaKey: null,
      runID: 'run-1',
      thread: 'task-1',
      logThread: 'task-1',
      tools: ['notes_read'],
      model: { model: 'model-a', profile: 'chat-direct' },
    }),
  ).rejects.toThrowWithMessage(Error, 'the run run-1 already has a tool endpoint');
});

test("it leaves a later writer's socket for the same run in place when its run stops", async () => {
  const ctx = await setupTest({ tools: [buildMockJsonToolDefinition({ name: 'notes_read' })] });

  const registry = buildToolRegistry(
    [buildMockJsonToolDefinition({ name: 'notes_read' })],
    testToolTextValues,
  );

  const other = await startToolEndpoint({
    logger: () => {},
    socketDir: join(ctx.dataDir, 'tools'),
    registry,
    decide: readStarterDecisionPoint(
      (tool) => registry.findTool(tool)?.definition.declaration ?? null,
    ),
    log: { ...ctx.log, writer: { ...ctx.log.writer, epoch: ctx.log.writer.epoch + 1 } },
    definitions: () => ({ snapshotHash: 'sha256:test' }),

    queue: {
      enqueue: mock(),
      readOpenRepeat: mock(() => Promise.resolve(null)),
      readOpenAsk: mock(() => Promise.resolve(null)),
      waitForOutcome: mock(),
    },
  });

  onTestFinished(() => other.stop());

  const stale = await ctx.endpoint.startRun({
    toolUseMetaKey: null,
    runID: 'conversation',
    thread: 'conversation',
    logThread: 'conversation',
    tools: ['notes_read'],
    model: { model: 'model-a', profile: 'chat-direct' },
  });

  const live = await other.startRun({
    toolUseMetaKey: null,
    runID: 'conversation',
    thread: 'conversation',
    logThread: 'conversation',
    tools: ['notes_read'],
    model: { model: 'model-a', profile: 'chat-direct' },
  });

  await stale.stop();

  const response = await Bun.fetch('http://localhost/mcp', {
    method: 'POST',
    unix: live.socketPath,
    headers: { authorization: `Bearer ${live.token}`, 'content-type': 'application/json' },
    body: '{}',
  });

  expect(response.status).toBe(400);
});

test('it gives a sandbox the socket of the run that owns it', async () => {
  const ctx = await setupTest({ tools: [buildMockJsonToolDefinition({ name: 'notes_read' })] });

  const run = await ctx.endpoint.startRun({
    toolUseMetaKey: null,
    runID: 'run-1',
    thread: 'task-1',
    logThread: 'task-1',
    tools: ['notes_read'],
    model: { model: 'model-a', profile: 'chat-direct' },
  });

  expect(ctx.endpoint.getToolTarget({ id: 'nixie-0123', owner: 'run-1' })).toStrictEqual(
    run.target,
  );
});

test('it gives the sandbox of a worker run the socket of the tool run that takes the worker run UUID', async () => {
  const ctx = await setupTest({ tools: [buildMockJsonToolDefinition({ name: 'notes_read' })] });

  const run = await ctx.endpoint.startRun({
    toolUseMetaKey: null,
    runID: '0d9c6a52-3f5e-4b6a-9a52-2f0f4f2b7c11',
    thread: 'task-1',
    logThread: 'task-1',
    tools: ['notes_read'],
    model: { model: 'model-a', profile: 'chat-direct' },
  });

  expect(
    ctx.endpoint.getToolTarget({
      id: 'nixie-0123',
      owner: 'worker_run:0d9c6a52-3f5e-4b6a-9a52-2f0f4f2b7c11',
    }),
  ).toStrictEqual(run.target);
});

test('it records each call of a tool run that names a parent under that parent', async () => {
  const ctx = await setupTest({ tools: [buildMockJsonToolDefinition({ name: 'notes_read' })] });

  const caller = await ctx.endpoint.startRun({
    toolUseMetaKey: null,
    runID: 'run-1',
    thread: 'task-1',
    logThread: 'task-1',
    tools: ['notes_read'],
    model: { model: 'model-a', profile: 'chat-direct' },
  });

  const callerClient = await startRunClient(caller);

  await callerClient.callTool({ name: 'notes_read', arguments: { query: 'a' } });

  const [parent] = await readRecords(ctx.log, { afterSequence: 0, kinds: ['tool_called'] });

  const worker = await ctx.endpoint.startRun({
    toolUseMetaKey: null,
    runID: 'run-2',
    thread: 'task-1',
    logThread: 'task-1',
    tools: ['notes_read'],
    model: { model: 'model-b', profile: 'worker' },
    parent: parent?.record.sequence ?? 0,
  });

  const workerClient = await startRunClient(worker);

  await workerClient.callTool({ name: 'notes_read', arguments: { query: 'b' } });

  const called = await readRecords(ctx.log, { afterSequence: 0, kinds: ['tool_called'] });

  expect(called.map((entry) => entry.record.parent)).toStrictEqual([
    null,
    parent?.record.sequence ?? 0,
  ]);
});

test('it gives a sandbox the socket of a run that another endpoint of the same writer owns', async () => {
  const ctx = await setupTest({ tools: [buildMockJsonToolDefinition({ name: 'notes_read' })] });

  const registry = buildToolRegistry(
    [buildMockJsonToolDefinition({ name: 'notes_read' })],
    testToolTextValues,
  );

  const other = await startToolEndpoint({
    logger: () => {},
    socketDir: join(ctx.dataDir, 'tools'),
    registry,
    decide: readStarterDecisionPoint(
      (tool) => registry.findTool(tool)?.definition.declaration ?? null,
    ),
    log: ctx.log,
    definitions: () => ({ snapshotHash: 'sha256:test' }),

    queue: {
      enqueue: mock(),
      readOpenRepeat: mock(() => Promise.resolve(null)),
      readOpenAsk: mock(() => Promise.resolve(null)),
      waitForOutcome: mock(),
    },
  });

  onTestFinished(() => other.stop());

  const run = await other.startRun({
    toolUseMetaKey: null,
    runID: 'sweeper',
    thread: 'sweeper',
    logThread: 'sweeper',
    tools: ['notes_read'],
    model: { model: 'model-a', profile: 'chat-direct' },
  });

  expect(ctx.endpoint.getToolTarget({ id: 'nixie-0123', owner: 'sweeper' })).toStrictEqual(
    run.target,
  );
});

test('it sends the listen acknowledgement while the listen stream stays open', async () => {
  const ctx = await setupTest({ tools: [buildMockJsonToolDefinition({ name: 'notes_read' })] });

  const run = await ctx.endpoint.startRun({
    toolUseMetaKey: null,
    runID: 'run-1',
    thread: 'task-1',
    logThread: 'task-1',
    tools: ['notes_read'],
    model: { model: 'model-a', profile: 'chat-direct' },
  });

  const response = await Bun.fetch('http://localhost/mcp', {
    method: 'POST',
    unix: run.socketPath,
    headers: {
      authorization: `Bearer ${run.token}`,
      accept: 'application/json, text/event-stream',
      'content-type': 'application/json',
      'mcp-method': 'subscriptions/listen',
      'mcp-protocol-version': '2026-07-28',
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'subscriptions/listen',
      params: {
        notifications: { toolsListChanged: true },
        _meta: {
          'io.modelcontextprotocol/protocolVersion': '2026-07-28',
          'io.modelcontextprotocol/clientInfo': { name: 'claude-code', version: '2.1.293' },
          'io.modelcontextprotocol/clientCapabilities': {},
        },
      },
    }),
  });

  const first = await response.body?.pipeThrough(new TextDecoderStream()).getReader().read();

  expect(first?.done).toBeFalse();
  expect(first?.value).toInclude('notifications/subscriptions/acknowledged');
});

test("it runs an approved call under the session and the step run of the token's step", async () => {
  const contexts: ToolContext[] = [];

  const ctx = await setupTest({
    tools: [
      buildMockJsonToolDefinition({
        name: 'notes_wipe',
        declaration: { effects: ['export'] },
        run: (_call, context) => {
          contexts.push(context);

          return Promise.resolve({ status: 'ok', result: { text: 'wiped' } });
        },
      }),
    ],
  });

  const run = await ctx.endpoint.startRun({
    toolUseMetaKey: null,
    runID: 'run-1',
    thread: 'task-1',
    logThread: 'task-1',
    tools: ['notes_wipe'],
    model: { model: 'model-a', profile: 'chat-direct' },
  });

  const session = { key: 'session-a', invalidatedThrough: 4 };
  const step = run.startStep('task-1@1', session);

  const client = await startRunClient(run, step.token);

  await client.callTool({ name: 'notes_wipe', arguments: { query: 'old' } });

  const approved = await run.runApproved(step.token, {
    actionID: 'proposal-1',
    tool: 'notes_wipe',
    input: { query: 'old' },
    callSequence: 1,
    actionHash: buildActionHash({
      tool: 'notes_wipe',
      input: { query: 'old' },
      destinations: [],
      deadlineAt: null,
    }),
  });

  expect(approved).toMatchObject({ status: 'done' });

  expect(contexts.map((context) => [context.run.stepRunID, context.run.session])).toStrictEqual([
    ['task-1@1', session],
  ]);
});

test('it refuses an approved call under the token of a step that stopped', async () => {
  const ctx = await setupTest({ tools: [buildMockJsonToolDefinition({ name: 'notes_wipe' })] });

  const run = await ctx.endpoint.startRun({
    toolUseMetaKey: null,
    runID: 'run-1',
    thread: 'task-1',
    logThread: 'task-1',
    tools: ['notes_wipe'],
    model: { model: 'model-a', profile: 'chat-direct' },
  });

  const step = run.startStep('task-1@1');

  await step.stop();

  const settled = await Promise.allSettled([
    run.runApproved(step.token, {
      actionID: 'proposal-1',
      tool: 'notes_wipe',
      input: { query: 'old' },
      callSequence: 1,
      actionHash: 'sha256:any',
    }),
  ]);

  expect(settled).toMatchObject([{ status: 'rejected', reason: expect.any(Error) }]);
});

test('it lists no tool of a server that the run names before the server exposes one', async () => {
  const ctx = await setupTest({ tools: [] });
  const run = await ctx.startServerRun(['boxxy.*']);
  const client = await startRunClient(run);
  const listed = await client.listTools();

  expect(listed.tools.map((tool) => tool.name)).toStrictEqual([]);
});

test('it lists the tools of the named server that the server exposes after the run starts, and no tool of another server', async () => {
  const ctx = await setupTest({ tools: [] });
  const run = await ctx.startServerRun(['boxxy.*']);
  const client = await startRunClient(run);

  ctx.server.expose(['boxxy.item_get', 'boxxy.item_list', 'boxxy2.other']);

  const listed = await client.listTools();

  expect(listed.tools.map((tool) => tool.name)).toStrictEqual([
    'boxxy.item_get',
    'boxxy.item_list',
  ]);
});

test('it runs a tool that the server exposes after the run starts', async () => {
  const ctx = await setupTest({ tools: [] });
  const run = await ctx.startServerRun(['boxxy.*']);
  const client = await startRunClient(run);

  ctx.server.expose(['boxxy.item_get', 'boxxy.item_list']);

  const result = await client.callTool({ name: 'boxxy.item_list', arguments: { query: 'milk' } });

  expect(result.structuredContent).toStrictEqual({ text: 'a note' });
});

test('it refuses a call to a tool of a server that the run does not name', async () => {
  const ctx = await setupTest({ tools: [] });
  const run = await ctx.startServerRun(['boxxy.item_get']);
  const client = await startRunClient(run);

  ctx.server.expose(['boxxy.item_get', 'boxxy.item_list', 'boxxy2.other']);

  const result = await client.callTool({ name: 'boxxy.item_list', arguments: { query: 'milk' } });

  expect(result.isError).toBe(true);
});

test('it marks each tool whose definition is not loaded as deferred, with its group as the search hint', async () => {
  const ctx = await setupTest({
    tools: [
      buildMockJsonToolDefinition({ name: 'memory.recall', loaded: true }),
      buildMockJsonToolDefinition({ name: 'phone.send' }),
      buildMockJsonToolDefinition({ name: 'moment.keep' }),
    ],
    toolGroups: { ownerName: 'Robin', serverDescriptions: {} },
  });

  const run = await ctx.startServerRun(['memory.recall', 'phone.send', 'moment.keep']);
  const client = await startRunClient(run);
  const listed = await client.listTools();

  expect(
    listed.tools.map((tool) => [
      tool.name,
      // oxlint-disable-next-line no-underscore-dangle -- _meta is the MCP field's name
      tool._meta,
    ]),
  ).toStrictEqual([
    ['memory.recall', undefined],
    [
      'phone.send',
      {
        'anthropic/alwaysLoad': false,
        'anthropic/searchHint': 'your own number, to read and send texts.',
      },
    ],
    [
      'moment.keep',
      {
        'anthropic/alwaysLoad': false,
        'anthropic/searchHint':
          'keep a stretch of the conversation as a moment, to read its exact words later.',
      },
    ],
  ]);
});

test('it defers a tool that an MCP server exposes under the name of a loaded tool of its own', async () => {
  const ctx = await setupTest({
    tools: [],
    toolGroups: { ownerName: 'Robin', serverDescriptions: {} },
  });

  const run = await ctx.startServerRun(['call.*']);
  const client = await startRunClient(run);

  ctx.server.expose(['call.hang_up']);

  const listed = await client.listTools();

  expect(
    listed.tools.map((tool) => [
      tool.name,
      // oxlint-disable-next-line no-underscore-dangle -- _meta is the MCP field's name
      tool._meta,
    ]),
  ).toStrictEqual([['call.hang_up', { 'anthropic/alwaysLoad': false }]]);
});

test('it defers a tool that an MCP server exposes and hints it with the description of its server', async () => {
  const ctx = await setupTest({
    tools: [],
    toolGroups: {
      ownerName: 'Robin',
      serverDescriptions: { boxxy: 'issues and releases for the harbor project' },
    },
  });

  const run = await ctx.startServerRun(['boxxy.*', 'boxxy2.*']);
  const client = await startRunClient(run);

  ctx.server.expose(['boxxy.item_get', 'boxxy2.other']);

  const listed = await client.listTools();

  expect(
    listed.tools.map((tool) => [
      tool.name,
      // oxlint-disable-next-line no-underscore-dangle -- _meta is the MCP field's name
      tool._meta,
    ]),
  ).toStrictEqual([
    [
      'boxxy.item_get',
      {
        'anthropic/alwaysLoad': false,
        'anthropic/searchHint': 'issues and releases for the harbor project',
      },
    ],
    ['boxxy2.other', { 'anthropic/alwaysLoad': false }],
  ]);
});
