import { expect, onTestFinished, test } from 'bun:test';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { nixieSchema } from '@heynixie/db/migration';
import { loadDeploymentConfig } from '../deployment/load-deployment-config';
import { seedHeldTasks } from './seed-held-tasks';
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

test('it keeps the leases and the tasks that a start swept', async () => {
  const nixie = await startSpawnedNixie();
  const seeded = await seedHeldTasks(nixie);

  const first = nixie.harness.start();

  await first.ready;

  const states = nixie.readSweptStates();

  expect(states).toHaveLength(1);

  expect(states[0]?.leases).toIncludeSameMembers([
    { kind: 'task', workID: 'conversation', holder: null, generation: 1 },
    { kind: 'task', workID: seeded.heldID, holder: null, generation: 1 },
    { kind: 'task', workID: seeded.pausedID, holder: null, generation: 1 },
  ]);

  expect(states[0]?.tasks).toIncludeAllPartialMembers([
    { id: 'conversation' },
    { id: seeded.heldID, state: 'waiting' },
    { id: seeded.pausedID, state: 'paused' },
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

test("it rejects the wait for ready with the retry's message once nixie retries a start step before ready", async () => {
  const directory = await mkdtemp(join(tmpdir(), 'nixie-retrying-'));

  onTestFinished(() => rm(directory, { recursive: true, force: true }));

  // a nixie that logs one retry of its start and never gets ready
  const entry = join(directory, 'retrying-nixie.ts');

  await Bun.write(
    entry,
    [
      'console.log(JSON.stringify({ event: "start.retry", step: "sandbox_runner", delayMs: 1000,',
      '  error: "Error", message: "the sandbox host runs version 2, and the client takes 3" }));',
      'setInterval(() => {}, 1000);',
    ].join('\n'),
  );

  const nixie = await startSpawnedNixie({ entry });

  expect(nixie.harness.start().ready).rejects.toThrow(
    'nixie retried its start step sandbox_runner: the sandbox host runs version 2, and the client takes 3',
  );
});

test("it rejects the wait for a release's ready with the retry's message once it retries a start step before ready", async () => {
  const directory = await mkdtemp(join(tmpdir(), 'nixie-retrying-release-'));

  onTestFinished(() => rm(directory, { recursive: true, force: true }));

  // a release that logs one retry of its start and never logs ready
  const entry = join(directory, 'retrying-release.ts');

  await Bun.write(
    entry,
    [
      'console.log(JSON.stringify({ event: "start.retry", step: "add_images", delayMs: 1000,',
      '  error: "Error", message: "impd did not add the image nixie-loop-0123456789ab" }));',
      'setInterval(() => {}, 1000);',
    ].join('\n'),
  );

  const nixie = await startSpawnedNixie();

  expect(nixie.harness.startRelease(entry).ready).rejects.toThrow(
    'nixie retried its start step add_images: impd did not add the image nixie-loop-0123456789ab',
  );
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
