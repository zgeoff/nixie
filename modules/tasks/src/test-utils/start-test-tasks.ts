import { onTestFinished } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { budgetProjections } from '@heynixie/budgets';
import type { Log } from '@heynixie/log/records';
import { logProjections } from '@heynixie/log/records';
import type { Writer } from '@heynixie/log/storage';
import { startTestWriter } from '@heynixie/log/test-utils';
import type { FakeClock } from '@zgeoff/testing/clock';
import { createFakeClock } from '@zgeoff/testing/clock';
import { tasksProjections } from '../task/projection/tasks-projections';
import type { TasksContext } from '../types';
import type { TestDefinitionStore } from './build-test-definition-readers';
import { buildTestDefinitionStore } from './build-test-definition-readers';
import { buildTestRunSettings } from './build-test-run-settings';
import { buildTestTaskRunners } from './build-test-task-runners';

export interface TestTasks {
  readonly defer: (cleanup: () => Promise<void>) => void;
  readonly dataDir: string;
  readonly writer: Writer;
  readonly clock: FakeClock;
  readonly context: TasksContext;

  // the versions and run policies that the context's definition readers answer with
  readonly definitionStore: TestDefinitionStore;
}

export async function startTestTasks(): Promise<TestTasks> {
  const stack = new AsyncDisposableStack();

  onTestFinished(() => stack.disposeAsync());

  const dataDir = await mkdtemp(join(tmpdir(), 'nixie-tasks-'));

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
    projections: [...logProjections, ...budgetProjections, ...tasksProjections],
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
    context: {
      log,
      clock,
      definitions: () => ({ snapshotHash: 'sha256:test' }),
      runSettings: buildTestRunSettings(),
      runners: buildTestTaskRunners(),
      readDefinitionVersion: definitionStore.readDefinitionVersion,
      readDefinitionRunPolicy: definitionStore.readDefinitionRunPolicy,
      readDefinitionNextFire: definitionStore.readDefinitionNextFire,
    },
  };
}
