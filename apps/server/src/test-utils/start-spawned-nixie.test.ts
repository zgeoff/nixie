import { expect, onTestFinished, test } from 'bun:test';
import { existsSync } from 'node:fs';
import { nixieSchema } from '@heynixie/db/migration';
import { loadDeploymentConfig } from '../deployment/load-deployment-config';
import type { SpawnedNixieOptions } from './start-spawned-nixie';
import { startSpawnedNixie } from './start-spawned-nixie';

async function setupTest(options: SpawnedNixieOptions = {}) {
  return { nixie: await startSpawnedNixie(options) };
}

test('it starts nixie on the crash harness clock at 1,000,000 ms', async () => {
  const nixie = await startSpawnedNixie();

  const first = nixie.harness.start();

  await first.ready;

  expect(nixie.harness.now()).toBe(1_000_000);
});

test('it reads back the records that nixie writes', async () => {
  const nixie = await startSpawnedNixie();

  const first = nixie.harness.start();

  await first.ready;

  const created = await first.request('createTask', { brief: 'Wait an hour.' });

  const taskID = String(created);

  const record = await nixie.waitForRecord((candidate) => candidate.stepKey === `${taskID}:1`);

  expect(record).toMatchObject({ thread: taskID, stepKey: `${taskID}:1` });
});

test('it keeps the leases and the tasks that each start swept', async () => {
  const nixie = await startSpawnedNixie();

  const taskID = 'wait-an-hour';
  const first = nixie.harness.start([{ point: 'claim.after', workID: taskID }]);

  await first.ready;

  await first.request('createTask', { brief: 'Wait an hour.', taskID });
  await first.waitForArrival('claim.after', taskID);
  await first.kill();

  const second = nixie.harness.start();

  await second.ready;

  const states = nixie.readSweptStates();

  expect(states[0]).toStrictEqual({ leases: [], tasks: [] });

  expect(states[1]?.leases).toIncludeAllPartialMembers([
    { kind: 'task', workID: taskID, holder: null, generation: 1 },
  ]);

  expect(states[1]?.tasks).toIncludeAllPartialMembers([
    { id: 'conversation' },
    { id: taskID, state: 'ready' },
  ]);
});

test('it removes its directory once the test finishes', async () => {
  const nixie = await startSpawnedNixie();

  const first = nixie.harness.start();

  await first.ready;

  onTestFinished(() => {
    expect(existsSync(nixie.directory)).toBeFalse();
  });
});

test('it reads the records and the exit once nixie exits', async () => {
  const nixie = await startSpawnedNixie();

  const server = nixie.harness.start();

  await server.ready;

  server.signal('SIGTERM');

  const run = await server.waitForExit();

  expect(run.exit).toStrictEqual({ code: 0, signal: null });
  expect(run.records).toIncludeAllPartialMembers([{ kind: 'definitions_seeded' }]);
});

test('it rejects a wait for a log event once nixie exits without it', async () => {
  const nixie = await startSpawnedNixie();

  const server = nixie.harness.start();

  await server.ready;

  server.signal('SIGTERM');

  await server.waitForExit();

  expect(server.waitForLogEvent('no-such-event')).rejects.toThrow(
    /^nixie exited without the log event no-such-event:\n/u,
  );
});

test('it returns from the stop signal once nixie logs that its stop began', async () => {
  const nixie = await startSpawnedNixie();

  const server = nixie.harness.start();

  await server.ready;

  await server.sendStopSignal();

  expect(server.readOutput()).toInclude('"event":"stopping"');
});

test('it reads nixie.db and keys.db from the data directory', async () => {
  const nixie = await startSpawnedNixie();

  const server = nixie.harness.start();

  await server.ready;

  const files = await nixie.readDataFiles();

  expect(files.map((file) => file.name)).toIncludeAllMembers(['nixie.db', 'keys.db']);
});

test('it starts nixie again on the same data directory once it exits', async () => {
  const ctx = await setupTest();

  const first = ctx.nixie.harness.start();

  const firstStarted = await first.waitForLogEvent('writer.started');

  first.signal('SIGTERM');

  await first.exited;

  const again = ctx.nixie.harness.start();

  const againStarted = await again.waitForLogEvent('writer.started');

  expect([firstStarted['epoch'], againStarted['epoch']]).toStrictEqual([1, 2]);
  expect(againStarted['schemaFrom']).toBe(nixieSchema.migrations.length);
});

test('it starts nixie on a migrated copy of the template', async () => {
  const ctx = await setupTest();
  const started = await ctx.nixie.harness.start().waitForLogEvent('writer.started');

  expect(started).toMatchObject({
    isCopied: false,
    schemaFrom: nixieSchema.migrations.length,
    schemaTo: nixieSchema.migrations.length,
  });
});

test('it migrates an empty data directory when asked to leave it empty', async () => {
  const ctx = await setupTest({ isDataEmpty: true });
  const started = await ctx.nixie.harness.start().waitForLogEvent('writer.started');

  expect(started).toMatchObject({
    isCopied: false,
    schemaFrom: 0,
    schemaTo: nixieSchema.migrations.length,
  });
});

test('it reads the ID of each sandbox the process double holds', async () => {
  const nixie = await startSpawnedNixie();

  const server = nixie.harness.start();

  await server.ready;

  const ids = await nixie.readSandboxIDs();

  server.signal('SIGTERM');

  const run = await server.waitForExit();

  expect(ids.length).toBeGreaterThan(0);

  expect(
    run.records
      .filter((record) => record.kind === 'sandbox.created')
      .map((record) => record.payload['sandboxID']),
  ).toIncludeAllMembers([...ids]);
});

test('it writes the log level it names into the configuration', async () => {
  const nixie = await startSpawnedNixie({ logLevel: 'warn' });
  const config = await loadDeploymentConfig(nixie.configPath);

  expect(config.server.logLevel).toBe('warn');
});

test('it gives the checker its own scripted model when asked', async () => {
  const nixie = await startSpawnedNixie({ isCheckerScripted: true });
  const config = await loadDeploymentConfig(nixie.configPath);

  expect(config.models.profiles['scripted-checker']?.baseURL).toBe(nixie.checkerModel.url);
});

test('it gives the checker an hour on the harness clock before its timeout', async () => {
  const nixie = await startSpawnedNixie();
  const config = await loadDeploymentConfig(nixie.configPath);

  expect(config.memory.checkerTimeoutMs).toBe(3_600_000);
});
