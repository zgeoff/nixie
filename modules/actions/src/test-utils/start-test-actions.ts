import { onTestFinished } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Log } from '@heynixie/log/records';
import { logProjections } from '@heynixie/log/records';
import { startTestWriter } from '@heynixie/log/test-utils';
import { mapActionProposalRecord } from '@heynixie/policy/action';
import { buildProposalsProjection } from '@heynixie/proposals';
import { tasksProjections } from '@heynixie/tasks/task';
import { buildTestDefinitionStore } from '@heynixie/tasks/test-utils';
import type { TestTasks } from '@heynixie/tasks/test-utils';
import { createFakeClock } from '@zgeoff/testing/clock';
import { actionsProjection } from '../action/actions-projection';
import { buildTestActionsContext } from './build-test-actions-context';

export async function startTestActions(): Promise<TestTasks> {
  const stack = new AsyncDisposableStack();

  onTestFinished(() => stack.disposeAsync());

  const dataDir = await mkdtemp(join(tmpdir(), 'nixie-actions-'));

  stack.defer(() => rm(dataDir, { recursive: true, force: true }));

  const writer = await startTestWriter({ dataDir });

  stack.defer(() => writer.stop());

  const deploymentKey = await crypto.subtle.generateKey({ name: 'AES-KW', length: 256 }, false, [
    'wrapKey',
    'unwrapKey',
  ]);

  const log: Log = {
    writer,
    deploymentKey,
    projections: [
      ...logProjections,
      ...tasksProjections,
      actionsProjection,
      buildProposalsProjection([mapActionProposalRecord]),
    ],
  };

  const clock = createFakeClock({ startMs: 1_000_000 });
  const definitionStore = buildTestDefinitionStore();

  return {
    defer: (cleanup) => {
      stack.defer(cleanup);
    },
    dataDir,
    writer,
    clock,
    definitionStore,
    context: buildTestActionsContext({
      log,
      clock,
      definitions: () => ({ snapshotHash: 'sha256:test' }),
      definitionStore,
    }),
  };
}
