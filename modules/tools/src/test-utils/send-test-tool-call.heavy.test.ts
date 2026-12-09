import { expect, mock, onTestFinished, test } from 'bun:test';
import { join } from 'node:path';
import { readStarterDecisionPoint } from '@heynixie/policy/test-utils';
import { buildToolRegistry } from '../build-tool-registry';
import { startToolEndpoint } from '../start-tool-endpoint';
import { buildMockJsonToolDefinition } from './build-mock-json-tool-definition';
import { sendTestToolCall } from './send-test-tool-call';
import { setupTestLog } from './setup-test-log';
import { testToolTextValues } from './test-tool-text-values';

async function setupTest() {
  const testLog = await setupTestLog();

  return { dataDir: testLog.dataDir, log: testLog.log };
}

test('it calls a tool on the run endpoint with the run token and returns its result', async () => {
  const ctx = await setupTest();

  const registry = buildToolRegistry(
    [
      buildMockJsonToolDefinition({
        name: 'notes_read',
        run: () => Promise.resolve({ status: 'ok', result: { text: 'Buy oat milk.' } }),
      }),
    ],
    testToolTextValues,
  );

  const endpoint = await startToolEndpoint({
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
      readRepeat: mock(),
      readOpenRepeat: mock(),
      readOpenAsk: mock(),
      waitForOutcome: mock(),
    },
  });

  onTestFinished(() => endpoint.stop());

  const run = await endpoint.startRun({
    toolUseMetaKey: null,
    runID: 'run-1',
    thread: 'task-1',
    logThread: 'task-1',
    tools: ['notes_read'],
    model: { model: 'claude-test-1', profile: 'chat-direct' },
  });

  const result = await sendTestToolCall({
    target: run.target,
    token: run.token,
    name: 'notes_read',
    input: { query: 'milk' },
  });

  expect(result).toInclude('Buy oat milk.');
});

test('it rejects a call that carries a token the endpoint does not know', async () => {
  const ctx = await setupTest();

  const registry = buildToolRegistry(
    [buildMockJsonToolDefinition({ name: 'notes_read' })],
    testToolTextValues,
  );

  const endpoint = await startToolEndpoint({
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
      readRepeat: mock(),
      readOpenRepeat: mock(),
      readOpenAsk: mock(),
      waitForOutcome: mock(),
    },
  });

  onTestFinished(() => endpoint.stop());

  const run = await endpoint.startRun({
    toolUseMetaKey: null,
    runID: 'run-1',
    thread: 'task-1',
    logThread: 'task-1',
    tools: ['notes_read'],
    model: { model: 'claude-test-1', profile: 'chat-direct' },
  });

  expect(
    sendTestToolCall({
      target: run.target,
      token: 'not-the-token',
      name: 'notes_read',
      input: { query: 'milk' },
    }),
  ).rejects.toThrow();
});

test('it rejects a target that is not a Unix socket', () => {
  expect(
    sendTestToolCall({
      target: { host: '127.0.0.1', port: 8901 },
      token: 'token',
      name: 'notes_read',
      input: {},
    }),
  ).rejects.toThrow('the test endpoint listens on a Unix socket');
});
