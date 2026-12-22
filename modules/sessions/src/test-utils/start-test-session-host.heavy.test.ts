import { expect, onTestFinished, test } from 'bun:test';
import { stat } from 'node:fs/promises';
import { threadsProjection } from '@heynixie/log/records';
import { buildSandboxRecorder, readSandboxOwners } from '@heynixie/sandbox';
import { buildMockSandboxSpec } from '@heynixie/sandbox/test-utils';
import { readTestTasks } from '@heynixie/tasks/test-utils';
import { startTestSessionHost } from './start-test-session-host';

test('it starts a log with the tasks and sandboxes projections, and the stub guest', async () => {
  const host = await startTestSessionHost();

  expect(host.context.log.projections.map((projection) => projection.table)).toStrictEqual([
    'threads',
    'expired_keys',
    'nixie_pause',
    'pause_exemptions',
    'recoveries',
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

  onTestFinished(async () => {
    await expect(stat(host.dataDir)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  expect(host.socketDir).toStartWith(host.dataDir);
});
