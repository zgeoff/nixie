import { expect, mock, onTestFinished, test } from 'bun:test';
import { join } from 'node:path';
import { readStarterDecisionPoint } from '@heynixie/policy/test-utils';
import { buildToolRegistry } from '../build-tool-registry';
import { startToolEndpoint } from '../start-tool-endpoint';
import { buildMockJsonToolDefinition } from './build-mock-json-tool-definition';
import { setupTestLog } from './setup-test-log';
import { testToolTextValues } from './test-tool-text-values';
import { withTestToolClient } from './with-test-tool-client';

async function setupTest() {
  const testLog = await setupTestLog();

  return { dataDir: testLog.dataDir, log: testLog.log };
}

test('it runs the callback with a client connected to the run endpoint and returns its result', async () => {
  const ctx = await setupTest();

  const registry = buildToolRegistry(
    [
      buildMockJsonToolDefinition({ name: 'notes_read' }),
      buildMockJsonToolDefinition({ name: 'notes_search' }),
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

  const result = await withTestToolClient(
    { target: run.target, token: run.token },
    async (client) => {
      const listed = await client.listTools();

      return listed.tools.map((tool) => tool.name);
    },
  );

  expect(result).toStrictEqual(['notes_read']);
});

test('it rejects a target that is not a Unix socket and never runs the callback', () => {
  const run = mock(() => Promise.resolve(null));

  expect(
    withTestToolClient({ target: { host: '127.0.0.1', port: 8901 }, token: 'token' }, run),
  ).rejects.toThrow('the test endpoint listens on a Unix socket');

  expect(run).not.toHaveBeenCalled();
});
