import { expect, mock, onTestFinished, test } from 'bun:test';
import { stat } from 'node:fs/promises';
import { threadsProjection } from '@heynixie/log/records';
import { readStarterDecisionPoint } from '@heynixie/policy/test-utils';
import { buildSandboxRecorder, readSandboxOwners } from '@heynixie/sandbox';
import { buildMockSandboxSpec, runGuestFrame } from '@heynixie/sandbox/test-utils';
import { readTestTasks } from '@heynixie/tasks/test-utils';
import { waitForCondition } from '@heynixie/testing';
import type { ToolOutcome } from '@heynixie/tools/definition';
import { startToolEndpoint } from '@heynixie/tools/endpoint';
import { buildToolRegistry } from '@heynixie/tools/registry';
import { buildMockToolDefinition } from '@heynixie/tools/test-utils';
import { buildMockTurnFrame } from '@heynixie/wire/test-utils';
import invariant from 'tiny-invariant';
import { startTestSessionHost } from './start-test-session-host';

test('it starts a log with the tasks and sandboxes projections, and the stub guest', async () => {
  const host = await startTestSessionHost();

  expect(host.context.log.projections.map((projection) => projection.table)).toStrictEqual([
    'threads',
    'expired_keys',
    'nixie_pause',
    'pause_exemptions',
    'recoveries',
    'spend_stop',
    'spend_route_stops',
    'spend_route_holds',
    'spend_provider_stops',
    'spend_provider_holds',
    'spend_ledger',
    'budget_charges',
    'tasks',
    'timers',
    'task_messages',
    'task_waits',
    'task_runs',
    'sandboxes',
  ]);

  expect(host.sandboxes).toBe(host.guest.adapter);
});

test('it folds the projections it is given after its own', async () => {
  const host = await startTestSessionHost({
    projections: [{ ...threadsProjection, table: 'notes' }],
  });

  expect(host.context.log.projections.map((projection) => projection.table)).toStrictEqual([
    'threads',
    'expired_keys',
    'nixie_pause',
    'pause_exemptions',
    'recoveries',
    'spend_stop',
    'spend_route_stops',
    'spend_route_holds',
    'spend_provider_stops',
    'spend_provider_holds',
    'spend_ledger',
    'budget_charges',
    'tasks',
    'timers',
    'task_messages',
    'task_waits',
    'task_runs',
    'sandboxes',
    'notes',
  ]);
});

test('it records each sandbox the stub guest creates in the log', async () => {
  const host = await startTestSessionHost();

  const sandbox = await host.sandboxes.create(
    buildMockSandboxSpec({ kind: 'worker', image: 'worker', owner: 'task-1' }),
  );

  const owners = await readSandboxOwners(host.context.log, host.sandboxes.id);

  const rows = await buildSandboxRecorder({
    log: host.context.log,
    definitions: host.context.definitions,
  }).list(host.sandboxes.id, 'task-1');

  expect({ owners, sandboxIDs: rows.map((row) => row.sandboxID) }).toStrictEqual({
    owners: ['task-1'],
    sandboxIDs: [sandbox.id],
  });
});

test("it sends a tool call of the stub guest's turn to the run endpoint of the sandbox's owner", async () => {
  const host = await startTestSessionHost();

  const runTool = mock(() =>
    Promise.resolve<ToolOutcome>({ status: 'ok', result: { text: 'Buy oat milk.' } }),
  );

  const registry = buildToolRegistry([
    buildMockToolDefinition({ name: 'notes_read', run: runTool }),
  ]);

  const endpoint = await startToolEndpoint({
    logger: () => {},
    socketDir: host.socketDir,
    registry,
    decide: readStarterDecisionPoint(
      (name) => registry.findTool(name)?.definition.declaration ?? null,
    ),
    log: host.context.log,
    definitions: host.context.definitions,
    queue: {
      enqueue: mock(),
      readOpenRepeat: mock(),
      readOpenAsk: mock(),
      waitForOutcome: mock(),
    },
  });

  onTestFinished(() => endpoint.stop());

  const run = await endpoint.startRun({
    toolUseMetaKey: null,
    runID: 'task-1',
    thread: 'task-1',
    logThread: 'task-1',
    tools: ['notes_read'],
    model: { model: 'claude-test-1', profile: 'chat-direct' },
  });

  const sandbox = await host.sandboxes.create(
    buildMockSandboxSpec({ kind: 'conversation', owner: 'task-1' }),
  );

  host.guest.addReplies(
    { toolUse: { name: 'mcp__nixie__notes_read', input: { query: 'milk' } } },
    { text: 'It says oat milk.' },
  );

  await runGuestFrame(sandbox, buildMockTurnFrame({ tools: { token: run.token } }));

  expect(runTool).toHaveBeenCalledOnce();

  expect(host.toolResults).toStrictEqual([
    { name: 'notes_read', result: expect.toInclude('Buy oat milk.') },
  ]);
});

test('it reads the names of the tools a turn of the stub guest is offered', async () => {
  const host = await startTestSessionHost();

  const registry = buildToolRegistry([
    buildMockToolDefinition({ name: 'notes_read' }),
    buildMockToolDefinition({ name: 'notes_search' }),
  ]);

  const endpoint = await startToolEndpoint({
    logger: () => {},
    socketDir: host.socketDir,
    registry,
    decide: readStarterDecisionPoint(
      (name) => registry.findTool(name)?.definition.declaration ?? null,
    ),
    log: host.context.log,
    definitions: host.context.definitions,
    queue: {
      enqueue: mock(),
      readOpenRepeat: mock(),
      readOpenAsk: mock(),
      waitForOutcome: mock(),
    },
  });

  onTestFinished(() => endpoint.stop());

  const run = await endpoint.startRun({
    toolUseMetaKey: null,
    runID: 'task-1',
    thread: 'task-1',
    logThread: 'task-1',
    tools: ['notes_search'],
    model: { model: 'claude-test-1', profile: 'chat-direct' },
  });

  const sandbox = await host.sandboxes.create(
    buildMockSandboxSpec({ kind: 'conversation', owner: 'task-1' }),
  );

  const gate = Promise.withResolvers<void>();

  host.guest.addReplies({ text: 'Found it.', gate: () => gate.promise });

  const turn = runGuestFrame(sandbox, buildMockTurnFrame({ tools: { token: run.token } }));

  await waitForCondition(() => host.guest.received.length === 1);

  const [received] = host.guest.received;

  invariant(received);

  const names = await host.readToolNames(received);

  gate.resolve();

  await turn;

  expect(names).toStrictEqual(['notes_search']);
});

test('it stops a deferred part while the log is still open', async () => {
  const host = await startTestSessionHost();

  const seen: { count: number | null } = { count: null };

  host.defer(async () => {
    const tasks = await readTestTasks(host.context.log.writer);

    seen.count = tasks.length;
  });

  onTestFinished(() => {
    expect(seen.count).toBe(0);
  });

  expect(host.defer).toBeFunction();
});

test('it removes the data directory when the test finishes', async () => {
  const host = await startTestSessionHost();

  onTestFinished(() => {
    expect(stat(host.dataDir)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  expect(host.socketDir).toStartWith(host.dataDir);
});
