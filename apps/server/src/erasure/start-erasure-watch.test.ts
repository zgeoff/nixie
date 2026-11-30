import { expect, mock, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { APIContext } from '@heynixie/api';
import {
  apiProjections,
  createAPIApp,
  createClientRegistry,
  createPasskeyState,
  defaultAPISettings,
  makeHostResponder,
} from '@heynixie/api';
import { buildIdentitySeeder, buildTestClient } from '@heynixie/api/test-utils';
import type { BackupPass } from '@heynixie/backup';
import { getBackupStagingDir, startBackupSchedule } from '@heynixie/backup';
import { writeTestBackupReceipt } from '@heynixie/backup/test-utils';
import type { HostContractClient } from '@heynixie/contract';
import { makeErasureRunner } from '@heynixie/log/erasure';
import { logProjections } from '@heynixie/log/records';
import { localDataStorage } from '@heynixie/log/storage';
import { buildTestErasureEffects, startTestWriter } from '@heynixie/log/test-utils';
import {
  defaultGateLimits,
  defaultOwnerPronouns,
  memoryProjections,
  startMemoryStore,
} from '@heynixie/memory';
import { buildMemorySeeder } from '@heynixie/memory/test-utils';
import { buildAllowingDecisionPoint } from '@heynixie/policy/test-utils';
import { tasksProjections } from '@heynixie/tasks/task';
import {
  buildTestDefinitionReaders,
  buildTestRunSettings,
  buildTestTaskRunners,
} from '@heynixie/tasks/test-utils';
import { waitForCondition } from '@heynixie/testing';
import { createORPCClient } from '@orpc/client';
import { RPCLink } from '@orpc/client/fetch';
import { createFakeClock } from '@zgeoff/testing/clock';
import invariant from 'tiny-invariant';
import { erasableDescriptors } from '../erasure/erasable-descriptors';
import { startTestConversationReset } from '../test-utils';

async function setupTest() {
  const stack = new AsyncDisposableStack();

  onTestFinished(() => stack.disposeAsync());

  const dataDir = await mkdtemp(join(tmpdir(), 'nixie-forget-backup-'));

  stack.defer(() => rm(dataDir, { recursive: true, force: true }));

  const clock = createFakeClock({ startMs: Date.parse('2026-11-02T09:00:00Z') });

  const writer = await startTestWriter({ dataDir, clock });

  stack.defer(() => writer.stop());

  const deploymentKey = await crypto.subtle.generateKey({ name: 'AES-KW', length: 256 }, false, [
    'wrapKey',
    'unwrapKey',
  ]);

  const context: APIContext = {
    log: {
      writer,
      deploymentKey,
      projections: [
        ...logProjections,
        ...tasksProjections,
        ...apiProjections,
        ...memoryProjections,
      ],
    },
    clock,
    definitions: () => ({ snapshotHash: 'sha256:test' }),
    runSettings: buildTestRunSettings(),
    ...buildTestDefinitionReaders(),
    runners: buildTestTaskRunners(),
    settings: defaultAPISettings,
    readZone: () => Promise.resolve('UTC'),
    features: [],
    passkeys: createPasskeyState(),
    clients: createClientRegistry({ clock }),
  };

  const memory = await startMemoryStore({
    log: context.log,
    definitions: context.definitions,
    erasure: makeErasureRunner({
      log: context.log,
      definitions: context.definitions,
      effects: buildTestErasureEffects().effects,
    }),
    gate: {
      check: () =>
        Promise.resolve({
          verdict: 'unsure',
          reason: 'no checker is wired',
          model: 'no-checker',
          failure: 'error',
        }),
      clock,
      defaultZone: 'UTC',
      limits: defaultGateLimits,
      ownerName: null,
      ownerPronouns: defaultOwnerPronouns,
      getPromptsInForce: () => ({ snapshotHash: 'sha256:test', prompts: {} }),
    },
  });

  stack.defer(() => memory.stop());

  const app = createAPIApp(
    context,
    { readMemory: () => memory, runInForceSeed: () => Promise.resolve() },
    () => null,
  ).listen({ hostname: '127.0.0.1', port: 0 });

  stack.defer(async () => {
    await app.stop(true);
  });

  const offContext: APIContext = {
    ...context,
    settings: { ...defaultAPISettings, isBackupEnabled: false },
  };

  const offApp = createAPIApp(
    offContext,
    { readMemory: () => memory, runInForceSeed: () => Promise.resolve() },
    () => null,
  ).listen({ hostname: '127.0.0.1', port: 0 });

  stack.defer(async () => {
    await offApp.stop(true);
  });

  const respond = makeHostResponder({
    context,
    readMemory: () => memory,
    readBackups: () => null,
    decide: buildAllowingDecisionPoint(),
    runInForceSeed: () => Promise.resolve(),
    readDefinitions: () => null,
    readPlaces: () => null,
    readInForce: () => null,
    wakeExports: () => {},
    runReset: () => Promise.reject(new Error('no full reset runs in this suite')),
    runConversationReset: () =>
      startTestConversationReset(context, {
        adapter: { id: 'stub', list: () => Promise.resolve([]) },
        log: () => {},
      }).run(),
    gate: { runCall: (call) => call() },
  });

  const respondOff = makeHostResponder({
    context: offContext,
    readMemory: () => memory,
    readBackups: () => null,
    decide: buildAllowingDecisionPoint(),
    runInForceSeed: () => Promise.resolve(),
    readDefinitions: () => null,
    readPlaces: () => null,
    readInForce: () => null,
    wakeExports: () => {},
    runReset: () => Promise.reject(new Error('no full reset runs in this suite')),
    runConversationReset: () =>
      startTestConversationReset(offContext, {
        adapter: { id: 'stub', list: () => Promise.resolve([]) },
        log: () => {},
      }).run(),
    gate: { runCall: (call) => call() },
  });

  const onPass = mock<(pass: BackupPass) => void>();
  const onError = mock<(error: unknown) => void>();

  return {
    dataDir,
    clock,
    memory,
    seed: {
      ...buildIdentitySeeder({ context }),
      ...buildMemorySeeder({ store: memory, log: context.log, clock }),
    },
    onPass,
    onError,
    context,
    buildClient: (token: string) => buildTestClient(`http://127.0.0.1:${app.server?.port}`, token),
    host: createORPCClient<HostContractClient>(
      new RPCLink({ url: 'http://localhost/rpc', fetch: respond }),
    ),
    buildOffClient: (token: string) =>
      buildTestClient(`http://127.0.0.1:${offApp.server?.port}`, token),
    offHost: createORPCClient<HostContractClient>(
      new RPCLink({ url: 'http://localhost/rpc', fetch: respondOff }),
    ),
    startSchedule: () => {
      const schedule = startBackupSchedule({
        context: {
          writer,
          storage: localDataStorage,
          legacyEnds: erasableDescriptors.flatMap((descriptor) => descriptor.legacyEnds),
        },
        intervalMs: 3_600_000,
        onAbandoned: () => {},
        onPass,
        onError,
      });

      stack.defer(() => schedule.stop());

      return schedule;
    },
  };
}

test('it keeps a forget pending while no set staged after it has published', async () => {
  const ctx = await setupTest();
  const laptop = await ctx.seed.identity({ deviceName: 'laptop' });

  const client = ctx.buildClient(laptop.token);

  const item = await ctx.seed.item({ text: 'Keeps a spare key under the mat' });

  ctx.startSchedule();

  await waitForCondition(() => ctx.onPass.mock.calls.length === 1);

  await client.memory.forget({
    clientActionID: crypto.randomUUID(),
    itemID: item.itemID,
    version: 1,
  });

  await waitForCondition(() =>
    ctx.onPass.mock.calls.some((call) => call[0].staged?.kind === 'forget'),
  );

  const earlier = ctx.onPass.mock.calls[0]?.[0].staged;

  invariant(earlier, 'the first pass staged a set before the forget');

  const status = await client.memory.readForgetStatus({ itemIDs: [item.itemID] });

  expect(status).toStrictEqual({
    deleted: [item.itemID],
    pending: [],
    backup: { state: 'pending' },
  });
});

test('it completes a forget once the receipt of the set staged after its delete arrives', async () => {
  const ctx = await setupTest();
  const laptop = await ctx.seed.identity({ deviceName: 'laptop' });

  const client = ctx.buildClient(laptop.token);

  const item = await ctx.seed.item({ text: 'Keeps a spare key under the mat' });

  ctx.startSchedule();

  await waitForCondition(() => ctx.onPass.mock.calls.length === 1);

  await client.memory.forget({
    clientActionID: crypto.randomUUID(),
    itemID: item.itemID,
    version: 1,
  });

  await waitForCondition(() =>
    ctx.onPass.mock.calls.some((call) => call[0].staged?.kind === 'forget'),
  );

  const forgetSet = ctx.onPass.mock.calls.find((call) => call[0].staged?.kind === 'forget')?.[0]
    .staged;

  invariant(forgetSet, 'a pass staged the forget set');

  await writeTestBackupReceipt(ctx.dataDir, { sequence: forgetSet.sequence, status: 'published' });

  await waitForCondition(() => {
    ctx.clock.advance(60_000);

    return ctx.onPass.mock.calls.some((call) =>
      call[0].received.some((receipt) => receipt.sequence === forgetSet.sequence),
    );
  });

  const status = await client.memory.readForgetStatus({ itemIDs: [item.itemID] });

  expect(status).toStrictEqual({
    deleted: [item.itemID],
    pending: [],
    backup: { state: 'complete' },
  });
});

test('it reports a failed prune with its reason, and keeps the forget open', async () => {
  const ctx = await setupTest();
  const laptop = await ctx.seed.identity({ deviceName: 'laptop' });

  const client = ctx.buildClient(laptop.token);

  const item = await ctx.seed.item({ text: 'Keeps a spare key under the mat' });

  ctx.startSchedule();

  await waitForCondition(() => ctx.onPass.mock.calls.length === 1);

  await client.memory.forget({
    clientActionID: crypto.randomUUID(),
    itemID: item.itemID,
    version: 1,
  });

  await waitForCondition(() =>
    ctx.onPass.mock.calls.some((call) => call[0].staged?.kind === 'forget'),
  );

  const forgetSet = ctx.onPass.mock.calls.find((call) => call[0].staged?.kind === 'forget')?.[0]
    .staged;

  invariant(forgetSet, 'a pass staged the forget set');

  await writeTestBackupReceipt(ctx.dataDir, {
    sequence: forgetSet.sequence,
    status: 'failed',
    failure: 'keys: prune exited 1',
  });

  await waitForCondition(() => {
    ctx.clock.advance(60_000);

    return ctx.onPass.mock.calls.some((call) =>
      call[0].received.some((receipt) => receipt.sequence === forgetSet.sequence),
    );
  });

  const status = await client.memory.readForgetStatus({ itemIDs: [item.itemID] });

  expect(status).toStrictEqual({
    deleted: [item.itemID],
    pending: [],
    backup: { state: 'failed', failure: 'keys: prune exited 1' },
  });
});

test('it completes a forget after a failed prune once the next scheduled set publishes', async () => {
  const ctx = await setupTest();
  const laptop = await ctx.seed.identity({ deviceName: 'laptop' });

  const client = ctx.buildClient(laptop.token);

  const item = await ctx.seed.item({ text: 'Keeps a spare key under the mat' });

  ctx.startSchedule();

  await waitForCondition(() => ctx.onPass.mock.calls.length === 1);

  await client.memory.forget({
    clientActionID: crypto.randomUUID(),
    itemID: item.itemID,
    version: 1,
  });

  await waitForCondition(() =>
    ctx.onPass.mock.calls.some((call) => call[0].staged?.kind === 'forget'),
  );

  const earlier = ctx.onPass.mock.calls[0]?.[0].staged;

  const forgetSet = ctx.onPass.mock.calls.find((call) => call[0].staged?.kind === 'forget')?.[0]
    .staged;

  invariant(earlier, 'the first pass staged a set before the forget');
  invariant(forgetSet, 'a pass staged the forget set');

  await writeTestBackupReceipt(ctx.dataDir, {
    sequence: forgetSet.sequence,
    status: 'failed',
    failure: 'keys: prune exited 1',
  });

  await waitForCondition(() => {
    ctx.clock.advance(60_000);

    return ctx.onPass.mock.calls.some(
      (call) =>
        call[0].staged?.kind === 'scheduled' && call[0].staged.sequence > forgetSet.sequence,
    );
  });

  const nextSet = ctx.onPass.mock.calls.findLast(
    (call) => call[0].staged?.kind === 'scheduled',
  )?.[0].staged;

  invariant(nextSet, 'a pass staged the next scheduled set');

  await writeTestBackupReceipt(ctx.dataDir, { sequence: nextSet.sequence, status: 'published' });

  await waitForCondition(() => {
    ctx.clock.advance(60_000);

    return ctx.onPass.mock.calls.some((call) =>
      call[0].received.some((receipt) => receipt.sequence === nextSet.sequence),
    );
  });

  const status = await client.memory.readForgetStatus({ itemIDs: [item.itemID] });

  expect(status).toStrictEqual({
    deleted: [item.itemID],
    pending: [],
    backup: { state: 'complete' },
  });
});

test('it keeps a forget pending while a staging error holds back its set', async () => {
  const ctx = await setupTest();
  const laptop = await ctx.seed.identity({ deviceName: 'laptop' });

  const client = ctx.buildClient(laptop.token);

  const item = await ctx.seed.item({ text: 'Keeps a spare key under the mat' });

  await writeFile(getBackupStagingDir(ctx.dataDir), 'a file where staging belongs');

  ctx.startSchedule();

  await client.memory.forget({
    clientActionID: crypto.randomUUID(),
    itemID: item.itemID,
    version: 1,
  });

  const errors = ctx.onError.mock.calls.length;

  await waitForCondition(() => {
    ctx.clock.advance(60_000);

    return ctx.onError.mock.calls.length > errors;
  });

  const status = await client.memory.readForgetStatus({ itemIDs: [item.itemID] });

  expect(status).toStrictEqual({
    deleted: [item.itemID],
    pending: [],
    backup: { state: 'pending' },
  });
});

test('it completes a forget whose set a staging error held back, once a later pass stages it', async () => {
  const ctx = await setupTest();
  const laptop = await ctx.seed.identity({ deviceName: 'laptop' });

  const client = ctx.buildClient(laptop.token);

  const item = await ctx.seed.item({ text: 'Keeps a spare key under the mat' });

  await writeFile(getBackupStagingDir(ctx.dataDir), 'a file where staging belongs');

  ctx.startSchedule();

  await client.memory.forget({
    clientActionID: crypto.randomUUID(),
    itemID: item.itemID,
    version: 1,
  });

  await waitForCondition(() => ctx.onError.mock.calls.length > 0);
  await rm(getBackupStagingDir(ctx.dataDir));

  await waitForCondition(() => {
    ctx.clock.advance(60_000);

    return ctx.onPass.mock.calls.some((call) => call[0].staged?.kind === 'forget');
  });

  const forgetSet = ctx.onPass.mock.calls.find((call) => call[0].staged?.kind === 'forget')?.[0]
    .staged;

  invariant(forgetSet, 'a pass staged the forget set');

  await writeTestBackupReceipt(ctx.dataDir, { sequence: forgetSet.sequence, status: 'published' });

  await waitForCondition(() => {
    ctx.clock.advance(60_000);

    return ctx.onPass.mock.calls.some((call) =>
      call[0].received.some((receipt) => receipt.sequence === forgetSet.sequence),
    );
  });

  const status = await client.memory.readForgetStatus({ itemIDs: [item.itemID] });

  expect(status).toStrictEqual({
    deleted: [item.itemID],
    pending: [],
    backup: { state: 'complete' },
  });
});

test('it keeps a forget pending past the backup interval while its set has no receipt', async () => {
  const ctx = await setupTest();
  const laptop = await ctx.seed.identity({ deviceName: 'laptop' });

  const client = ctx.buildClient(laptop.token);

  const item = await ctx.seed.item({ text: 'Keeps a spare key under the mat' });

  ctx.startSchedule();

  await waitForCondition(() => ctx.onPass.mock.calls.length === 1);

  await client.memory.forget({
    clientActionID: crypto.randomUUID(),
    itemID: item.itemID,
    version: 1,
  });

  await waitForCondition(() =>
    ctx.onPass.mock.calls.some((call) => call[0].staged?.kind === 'forget'),
  );

  ctx.clock.advance(3_600_000);

  const passes = ctx.onPass.mock.calls.length;

  await waitForCondition(() => {
    ctx.clock.advance(60_000);

    return ctx.onPass.mock.calls.length > passes;
  });

  const status = await client.memory.readForgetStatus({ itemIDs: [item.itemID] });

  expect(status).toStrictEqual({
    deleted: [item.itemID],
    pending: [],
    backup: { state: 'pending' },
  });
});

test('it completes a forget after a restart from the receipt the job wrote while nixie was down', async () => {
  const ctx = await setupTest();
  const laptop = await ctx.seed.identity({ deviceName: 'laptop' });

  const client = ctx.buildClient(laptop.token);

  const item = await ctx.seed.item({ text: 'Keeps a spare key under the mat' });

  const first = ctx.startSchedule();

  await waitForCondition(() => ctx.onPass.mock.calls.length === 1);

  await client.memory.forget({
    clientActionID: crypto.randomUUID(),
    itemID: item.itemID,
    version: 1,
  });

  await waitForCondition(() =>
    ctx.onPass.mock.calls.some((call) => call[0].staged?.kind === 'forget'),
  );

  await first.stop();

  const forgetSet = ctx.onPass.mock.calls.find((call) => call[0].staged?.kind === 'forget')?.[0]
    .staged;

  invariant(forgetSet, 'a pass staged the forget set');

  await writeTestBackupReceipt(ctx.dataDir, { sequence: forgetSet.sequence, status: 'published' });

  ctx.startSchedule();

  await waitForCondition(() =>
    ctx.onPass.mock.calls.some((call) =>
      call[0].received.some((receipt) => receipt.sequence === forgetSet.sequence),
    ),
  );

  const status = await client.memory.readForgetStatus({ itemIDs: [item.itemID] });

  expect(status).toStrictEqual({
    deleted: [item.itemID],
    pending: [],
    backup: { state: 'complete' },
  });
});

test('it reports a client forget as pending on its key backups', async () => {
  const ctx = await setupTest();
  const laptop = await ctx.seed.identity({ deviceName: 'laptop' });

  const client = ctx.buildClient(laptop.token);

  const item = await ctx.seed.item({ text: 'Keeps a spare key under the mat' });

  const forgotten = await client.memory.forget({
    clientActionID: crypto.randomUUID(),
    itemID: item.itemID,
    version: 1,
  });

  expect(forgotten).toStrictEqual({
    itemID: item.itemID,
    pending: false,
    backup: { state: 'pending' },
  });
});

test('it reports a host forget as pending on its key backups, as a client forget', async () => {
  const ctx = await setupTest();
  const item = await ctx.seed.item({ text: 'Keeps a spare key under the mat' });
  const forgotten = await ctx.host.memory.items.forget({ itemID: item.itemID, version: 1 });

  expect(forgotten).toStrictEqual({ itemID: item.itemID, backup: { state: 'pending' } });
});

test('it reports a reset of the memories as pending on its key backups, as a forget', async () => {
  const ctx = await setupTest();
  const item = await ctx.seed.item({ text: 'Keeps a spare key under the mat' });
  const reset = await ctx.host.memory.items.forgetAll();

  expect(reset).toStrictEqual({ itemIDs: [item.itemID], backup: { state: 'pending' } });
});

test('it reports a reset of the conversations as pending on its key backups, as a forget', async () => {
  const ctx = await setupTest();
  const reset = await ctx.host.resetConversations();

  expect(reset).toStrictEqual({
    resetAt: expect.toBeValidDate(),
    lastSequence: expect.any(Number),
    removedKeys: 0,
    shreddedRecords: 0,
    backup: { state: 'pending' },
  });
});

test('it reports a client forget as off on its key backups when backups are off', async () => {
  const ctx = await setupTest();
  const laptop = await ctx.seed.identity({ deviceName: 'laptop' });

  const client = ctx.buildOffClient(laptop.token);

  const item = await ctx.seed.item({ text: 'Keeps a spare key under the mat' });

  const forgotten = await client.memory.forget({
    clientActionID: crypto.randomUUID(),
    itemID: item.itemID,
    version: 1,
  });

  expect(forgotten).toStrictEqual({
    itemID: item.itemID,
    pending: false,
    backup: { state: 'off' },
  });
});

test('it reports a host forget as off on its key backups when backups are off, as a client forget', async () => {
  const ctx = await setupTest();
  const item = await ctx.seed.item({ text: 'Keeps a spare key under the mat' });
  const forgotten = await ctx.offHost.memory.items.forget({ itemID: item.itemID, version: 1 });

  expect(forgotten).toStrictEqual({ itemID: item.itemID, backup: { state: 'off' } });
});

test('it reports a reset of the memories as off on its key backups when backups are off, as a forget', async () => {
  const ctx = await setupTest();
  const item = await ctx.seed.item({ text: 'Keeps a spare key under the mat' });
  const reset = await ctx.offHost.memory.items.forgetAll();

  expect(reset).toStrictEqual({ itemIDs: [item.itemID], backup: { state: 'off' } });
});

test('it reports a reset of the conversations as off on its key backups when backups are off, as a forget', async () => {
  const ctx = await setupTest();
  const reset = await ctx.offHost.resetConversations();

  expect(reset).toStrictEqual({
    resetAt: expect.toBeValidDate(),
    lastSequence: expect.any(Number),
    removedKeys: 0,
    shreddedRecords: 0,
    backup: { state: 'off' },
  });
});

test('it completes a reset of the memories with the receipt of the set staged after it, as a forget', async () => {
  const ctx = await setupTest();
  const laptop = await ctx.seed.identity({ deviceName: 'laptop' });

  const client = ctx.buildClient(laptop.token);

  const item = await ctx.seed.item({ text: 'Keeps a spare key under the mat' });

  ctx.startSchedule();

  await waitForCondition(() => ctx.onPass.mock.calls.length === 1);

  await ctx.host.memory.items.forgetAll();

  await waitForCondition(() =>
    ctx.onPass.mock.calls.some((call) => call[0].staged?.kind === 'forget'),
  );

  const forgetSet = ctx.onPass.mock.calls.find((call) => call[0].staged?.kind === 'forget')?.[0]
    .staged;

  invariant(forgetSet, 'a pass staged the forget set');

  await writeTestBackupReceipt(ctx.dataDir, { sequence: forgetSet.sequence, status: 'published' });

  await waitForCondition(() => {
    ctx.clock.advance(60_000);

    return ctx.onPass.mock.calls.some((call) =>
      call[0].received.some((receipt) => receipt.sequence === forgetSet.sequence),
    );
  });

  const status = await client.memory.readForgetStatus({ itemIDs: [item.itemID] });

  expect(status).toStrictEqual({
    deleted: [item.itemID],
    pending: [],
    backup: { state: 'complete' },
  });
});

test('it stages a forget set for a reset of the conversations', async () => {
  const ctx = await setupTest();

  ctx.startSchedule();

  await waitForCondition(() => ctx.onPass.mock.calls.length === 1);

  await ctx.host.resetConversations();

  await waitForCondition(() =>
    ctx.onPass.mock.calls.some((call) => call[0].staged?.kind === 'forget'),
  );

  expect(ctx.onPass.mock.calls.flatMap((call) => call[0].staged?.kind ?? [])).toStrictEqual([
    'scheduled',
    'forget',
  ]);
});
