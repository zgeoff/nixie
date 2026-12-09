import { expect, mock, onTestFinished, test } from 'bun:test';
import { join } from 'node:path';
import { readStarterDecisionPoint } from '@heynixie/policy/test-utils';
import { buildToolRegistry } from '../build-tool-registry';
import { startToolEndpoint } from '../start-tool-endpoint';
import { buildMockJsonToolDefinition } from './build-mock-json-tool-definition';
import { readTestToolNames } from './read-test-tool-names';
import { setupTestLog } from './setup-test-log';
import { testToolTextValues } from './test-tool-text-values';

async function setupTest() {
  const testLog = await setupTestLog();

  return { dataDir: testLog.dataDir, log: testLog.log };
}

test('it reads the names of the tools a run endpoint offers to the run token', async () => {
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

  const names = await readTestToolNames({ target: run.target, token: run.token });

  expect(names).toStrictEqual(['notes_read']);
});
