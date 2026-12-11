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
  proposalsProjection,
} from '@heynixie/api';
import { buildIdentitySeeder, buildTestClient } from '@heynixie/api/test-utils';
import type { BackupPass } from '@heynixie/backup';
import { getBackupStagingDir, startBackupSchedule } from '@heynixie/backup';
import { writeTestBackupReceipt } from '@heynixie/backup/test-utils';
import type { HostContractClient } from '@heynixie/contract';
import { makeErasureRunner } from '@heynixie/log/erasure';
import { logProjections, readRecords } from '@heynixie/log/records';
import { localDataStorage } from '@heynixie/log/storage';
import { buildTestErasureEffects, startTestWriter } from '@heynixie/log/test-utils';
import {
  defaultGateLimits,
  defaultOwnerPronouns,
  memoryProjections,
  startMemoryStore,
} from '@heynixie/memory';
import {
  buildMemorySeeder,
  buildMockProvenance,
  createMemoryItem,
  noLogIndex,
  startTestMemoryStore,
  writeOwnerMessageRecord,
} from '@heynixie/memory/test-utils';
import { seedTranscriptRecords } from '@heynixie/models/test-utils';
import { buildAllowingDecisionPoint } from '@heynixie/policy/test-utils';
import { conversationTaskID, tasksProjections } from '@heynixie/tasks/task';
import {
  buildTaskSeeder,
  buildTestDefinitionReaders,
  buildTestRunSettings,
  buildTestTaskRunners,
} from '@heynixie/tasks/test-utils';
import { waitForCondition } from '@heynixie/testing';
import { startTestTurnInputs } from '@heynixie/turn-inputs/test-utils';
import { createORPCClient } from '@orpc/client';
import { RPCLink } from '@orpc/client/fetch';
import { createFakeClock } from '@zgeoff/testing/clock';
import invariant from 'tiny-invariant';
import { startTestConversationReset } from '../test-utils';
import type { PartReader } from '../types';
import { erasableDescriptors } from './erasable-descriptors';
import type { ErasureRunnerValues } from './start-erasure-runner';
import { startErasureRunner } from './start-erasure-runner';

type FinishEvidencePurges = ErasureRunnerValues['memory']['finishEvidencePurges'];

function setupTest() {
  return {
    startBackupForgets: async () => {
      const stack = new AsyncDisposableStack();

      onTestFinished(() => stack.disposeAsync());

      const dataDir = await mkdtemp(join(tmpdir(), 'nixie-forget-backup-'));

      stack.defer(() => rm(dataDir, { recursive: true, force: true }));

      const clock = createFakeClock({ startMs: Date.parse('2026-11-02T09:00:00Z') });

      const writer = await startTestWriter({ dataDir, clock });

      stack.defer(() => writer.stop());

      const deploymentKey = await crypto.subtle.generateKey(
        { name: 'AES-KW', length: 256 },
        false,
        ['wrapKey', 'unwrapKey'],
      );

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
          ownerName: 'the owner',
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
        buildClient: (token: string) =>
          buildTestClient(`http://127.0.0.1:${app.server?.port}`, token),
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
    },

    startRunnerInputs: async () => {
      const inputs = await startTestTurnInputs();

      await inputs.turnInputs.runStart();

      const context = {
        log: {
          ...inputs.log,
          projections: [
            ...logProjections,
            ...tasksProjections,
            ...memoryProjections,
            proposalsProjection,
          ],
        },
        clock: inputs.clock,
        definitions: () => ({ snapshotHash: 'sha256:test' }),
        runSettings: buildTestRunSettings(),
        ...buildTestDefinitionReaders(),
        runners: buildTestTaskRunners(),
      };

      const finishPurges = mock<FinishEvidencePurges>(() => Promise.resolve());

      const cleanupAndHoldSessions = mock<(cause: object) => Promise<void>>(() =>
        Promise.resolve(),
      );

      const values: ErasureRunnerValues = {
        conversation_imp: { cleanupSessions: mock(() => Promise.resolve()) },
        sandbox_runner: {
          cleanupSessions: mock(() => Promise.resolve()),
          cleanupAndHoldSessions,
        },
        memory: { finishEvidencePurges: finishPurges },
        phone: { bindForget: mock(() => {}) },
        vault: {
          service: {
            bindForget: mock(() => {}),
            clearSite: mock(() => Promise.resolve()),
          },
        },
        api_gate: { close: mock(() => Promise.resolve()) },
        log_index: noLogIndex,
      };

      const reader: PartReader<ErasureRunnerValues> = {
        get: (name) => values[name],
        find: (name) => values[name],
        waitFor: (name) => Promise.resolve(values[name]),
      };

      const runner = startErasureRunner(
        {
          context,
          apiContext: {
            ...context,
            settings: defaultAPISettings,
            readZone: () => Promise.resolve('UTC'),
            features: [],
            passkeys: createPasskeyState(),
            clients: createClientRegistry({ clock: inputs.clock }),
          },
          turnInputs: inputs.turnInputs,
          credentials: { store: { removeVault: () => Promise.resolve() } },
          vaultSlot: { isBound: () => false },
          cleanup: { stop: () => Promise.resolve() },
          tools: {
            adapter: { id: 'stub', list: () => Promise.resolve([]) },
            webFetch: { clearPauses: () => {} },
          },
          config: { backup: { isEnabled: false } },
        },
        reader,
      );

      return {
        runner,
        finishPurges,
        cleanupAndHoldSessions,
        writeMessage: (text: string) =>
          writeOwnerMessageRecord(context.log, {
            thread: conversationTaskID,
            text,
            spans: [{ start: 0, end: text.length, source: 'typed' }],
          }),
        seed: buildTaskSeeder({ context }),
        memory: await startTestMemoryStore(context, undefined, { erasure: runner }),

        // stores one request of a thread, as a step would
        writeInput: async (taskID: string, counter: number) => {
          const capture = await inputs.turnInputs.openCapture({
            step: { taskID, stepRunID: `${taskID}-step@1` },
            profile: inputs.profile,
            role: 'task',
            isRewritten: false,
          });

          await inputs.writeSpoolFile(capture.baseURL, {
            counter,
            body: new Uint8Array([counter]),
          });

          await capture.close({ callFrames: counter });
        },
        writeTranscript: (thread: string) => seedTranscriptRecords(context, thread),

        // every record of the log, read with its erasable fields
        readAll: async () => {
          const records = await readRecords(context.log, { afterSequence: 0 });

          return records.map((read) => read.record);
        },

        // each transcript record and invalidation of the thread, with its scope or its status
        readTranscript: async (thread: string) => {
          const records = await readRecords(context.log, {
            afterSequence: 0,
            thread,
            kinds: ['model.transcript_opened', 'model.message', 'model.session_invalidated'],
          });

          return records.map((read) => [
            read.record.kind,
            read.record.kind === 'model.session_invalidated'
              ? read.record.payload['scope']
              : read.record.erasable.status,
          ]);
        },
        readStates: async () => {
          const list = await inputs.turnInputs.list(20);

          return list.inputs
            .toSorted((first, second) => first.intakeSequence - second.intakeSequence)
            .map((input) => [input.taskID, input.state, input.removedCause]);
        },
      };
    },
  };
}

test('it keeps a forget pending while no set staged after it has published', async () => {
  const base = setupTest();

  const ctx = await base.startBackupForgets();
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
  const base = setupTest();

  const ctx = await base.startBackupForgets();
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
  const base = setupTest();

  const ctx = await base.startBackupForgets();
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
  const base = setupTest();

  const ctx = await base.startBackupForgets();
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
  const base = setupTest();

  const ctx = await base.startBackupForgets();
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
  const base = setupTest();

  const ctx = await base.startBackupForgets();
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
  const base = setupTest();

  const ctx = await base.startBackupForgets();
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
  const base = setupTest();

  const ctx = await base.startBackupForgets();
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
  const base = setupTest();

  const ctx = await base.startBackupForgets();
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
  const base = setupTest();

  const ctx = await base.startBackupForgets();
  const item = await ctx.seed.item({ text: 'Keeps a spare key under the mat' });
  const forgotten = await ctx.host.memory.items.forget({ itemID: item.itemID, version: 1 });

  expect(forgotten).toStrictEqual({ itemID: item.itemID, backup: { state: 'pending' } });
});

test('it reports a reset of the memories as pending on its key backups, as a forget', async () => {
  const base = setupTest();

  const ctx = await base.startBackupForgets();
  const item = await ctx.seed.item({ text: 'Keeps a spare key under the mat' });
  const reset = await ctx.host.memory.items.forgetAll();

  expect(reset).toStrictEqual({ itemIDs: [item.itemID], backup: { state: 'pending' } });
});

test('it reports a reset of the conversations as pending on its key backups, as a forget', async () => {
  const base = setupTest();

  const ctx = await base.startBackupForgets();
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
  const base = setupTest();

  const ctx = await base.startBackupForgets();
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
  const base = setupTest();

  const ctx = await base.startBackupForgets();
  const item = await ctx.seed.item({ text: 'Keeps a spare key under the mat' });
  const forgotten = await ctx.offHost.memory.items.forget({ itemID: item.itemID, version: 1 });

  expect(forgotten).toStrictEqual({ itemID: item.itemID, backup: { state: 'off' } });
});

test('it reports a reset of the memories as off on its key backups when backups are off, as a forget', async () => {
  const base = setupTest();

  const ctx = await base.startBackupForgets();
  const item = await ctx.seed.item({ text: 'Keeps a spare key under the mat' });
  const reset = await ctx.offHost.memory.items.forgetAll();

  expect(reset).toStrictEqual({ itemIDs: [item.itemID], backup: { state: 'off' } });
});

test('it reports a reset of the conversations as off on its key backups when backups are off, as a forget', async () => {
  const base = setupTest();

  const ctx = await base.startBackupForgets();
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
  const base = setupTest();

  const ctx = await base.startBackupForgets();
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
  const base = setupTest();

  const ctx = await base.startBackupForgets();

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

test('it removes the requests of a forgotten memory item on the conversation and a cleaned task, and those on another thread taken in from its first record', async () => {
  const base = setupTest();

  const ctx = await base.startRunnerInputs();
  const starter = await ctx.seed.conversationStep();

  const cleaned = await ctx.seed.task({
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
    options: { memory: 'read' },
  });

  const other = await ctx.seed.task({
    starter: starter.claim,
    name: 'Bin days',
    brief: 'Find the bin days for March.',
    options: { memory: 'none' },
  });

  await ctx.writeInput('conversation', 1);
  await ctx.writeInput(cleaned, 2);
  await ctx.writeInput(other, 3);

  const item = await createMemoryItem(ctx.memory, { text: 'Keeps bees on the roof' });

  await ctx.writeInput(other, 4);

  await ctx.memory.forget({
    target: item,
    provenance: { origin: 'owner', source: 'owner', taskID: null, proposalID: null, checks: null },
  });

  const states = await ctx.readStates();

  expect(states).toStrictEqual([
    ['conversation', 'removed', 'forget'],
    [cleaned, 'removed', 'forget'],
    [other, 'stored', null],
    [other, 'removed', 'forget'],
  ]);
});

test("it removes a task's requests taken in from the conversation's first record when it resets the conversation, and keeps one taken in before", async () => {
  const base = setupTest();

  const ctx = await base.startRunnerInputs();

  await ctx.writeInput('task-early', 1);
  await ctx.writeMessage('The spare key is under the blue pot.');
  await ctx.writeInput('task-later', 2);
  await ctx.writeInput(conversationTaskID, 3);
  await ctx.runner.forgetConversation.begin({ mode: 'conversations' }, { by: 'user' });
  await ctx.runner.forgetConversation.finish(conversationTaskID);

  const states = await ctx.readStates();

  expect(states).toStrictEqual([
    ['task-early', 'stored', null],
    ['task-later', 'removed', 'forget'],
    [conversationTaskID, 'removed', 'forget'],
  ]);
});

test("it keeps a task's request taken in after the last reset and before the conversation's next record when it resets the conversation again", async () => {
  const base = setupTest();

  const ctx = await base.startRunnerInputs();

  await ctx.writeMessage('The spare key is under the blue pot.');
  await ctx.runner.forgetConversation.begin({ mode: 'conversations' }, { by: 'user' });
  await ctx.runner.forgetConversation.finish(conversationTaskID);
  await ctx.writeInput('task-between', 1);
  await ctx.writeMessage('The bins go out on Tuesday.');
  await ctx.runner.forgetConversation.begin({ mode: 'conversations' }, { by: 'user' });
  await ctx.runner.forgetConversation.finish(conversationTaskID);

  const states = await ctx.readStates();

  expect(states).toStrictEqual([['task-between', 'stored', null]]);
});

test("it cleans and holds the task sessions from the conversation's last record when it resets the conversation", async () => {
  const base = setupTest();

  const ctx = await base.startRunnerInputs();

  await ctx.writeMessage('The spare key is under the blue pot.');

  const resetSequence = await ctx.writeMessage('The bins go out on Tuesday.');

  await ctx.runner.forgetConversation.begin({ mode: 'conversations' }, { by: 'user' });
  await ctx.runner.forgetConversation.finish(conversationTaskID);

  expect(ctx.cleanupAndHoldSessions.mock.calls).toStrictEqual([[{ resetSequence }]]);
});

test('it purges the memory items that quote a record of the conversation when it resets the conversation', async () => {
  const base = setupTest();

  const ctx = await base.startRunnerInputs();
  const recordSequence = await ctx.writeMessage('I keep bees on the allotment.');

  await ctx.memory.remember({
    text: 'Keeps bees on the allotment',
    evidence: { recordSequence, start: 0, end: 11 },
    evidenceQuote: 'I keep bees',
    provenance: buildMockProvenance(),
  });

  await ctx.runner.forgetConversation.begin({ mode: 'conversations' }, { by: 'user' });
  await ctx.runner.forgetConversation.finish(conversationTaskID);

  expect(ctx.finishPurges.mock.calls).toStrictEqual([[{ recordSequence }]]);
});

test("it shreds the transcript of a task that a forgotten memory item's cause does not name, and invalidates its thread", async () => {
  const base = setupTest();

  const ctx = await base.startRunnerInputs();
  const starter = await ctx.seed.conversationStep();

  const other = await ctx.seed.task({
    starter: starter.claim,
    name: 'Bin days',
    brief: 'Find the bin days for March.',
    options: { memory: 'none' },
  });

  await ctx.writeTranscript(other);

  const item = await createMemoryItem(ctx.memory, { text: 'Keeps bees on the roof' });

  await ctx.memory.forget({
    target: item,
    provenance: { origin: 'owner', source: 'owner', taskID: null, proposalID: null, checks: null },
  });

  const transcript = await ctx.readTranscript(other);

  expect(transcript).toStrictEqual([
    ['model.transcript_opened', 'shredded'],
    ['model.message', 'shredded'],
    ['model.session_invalidated', 'transcript'],
  ]);
});

test('it writes no transcript invalidation and keeps every other key when it forgets a memory item on a deployment with no loop transcript', async () => {
  const base = setupTest();

  const ctx = await base.startRunnerInputs();

  await ctx.writeMessage('The plums are ripe by the shed.');

  const item = await createMemoryItem(ctx.memory, { text: 'Keeps bees on the roof' });

  await ctx.memory.forget({
    target: item,
    provenance: { origin: 'owner', source: 'owner', taskID: null, proposalID: null, checks: null },
  });

  const records = await ctx.readAll();

  expect({
    transcriptInvalidations: records.filter(
      (record) =>
        record.kind === 'model.session_invalidated' && record.payload['scope'] === 'transcript',
    ).length,
    message: records.find((record) => record.kind === 'owner_message')?.erasable.status,
    finished: records.filter((record) => record.kind === 'erasure.finished').length,
  }).toStrictEqual({ transcriptInvalidations: 0, message: 'readable', finished: 1 });
});

test('it shreds the transcript of a task when it resets the conversation', async () => {
  const base = setupTest();

  const ctx = await base.startRunnerInputs();
  const starter = await ctx.seed.conversationStep();

  const task = await ctx.seed.task({
    starter: starter.claim,
    name: 'Bin days',
    brief: 'Find the bin days for March.',
    options: { memory: 'none' },
  });

  await ctx.writeTranscript(task);
  await ctx.runner.forgetConversation.begin({ mode: 'conversations' }, { by: 'user' });
  await ctx.runner.forgetConversation.finish(conversationTaskID);

  const transcript = await ctx.readTranscript(task);

  expect(transcript).toStrictEqual([
    ['model.transcript_opened', 'shredded'],
    ['model.message', 'shredded'],
    ['model.session_invalidated', 'transcript'],
  ]);
});
