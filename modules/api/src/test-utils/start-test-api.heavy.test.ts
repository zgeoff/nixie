import { expect, mock, onTestFinished, test } from 'bun:test';
import { existsSync } from 'node:fs';
import { queueTestAction } from '@heynixie/actions/test-utils';
import { clientHeaderName } from '@heynixie/contract';
import { writeRecords } from '@heynixie/log/records';
import { readTestTasks } from '@heynixie/tasks/test-utils';
import invariant from 'tiny-invariant';
import { runRecordForget } from '../record/run-record-forget';
import { buildSeeder } from './build-seeder';
import { buildTestClient } from './build-test-client';
import { createDeviceSession } from './create-device-session';
import { startTestAPI } from './start-test-api';

test('it serves the API on a loopback port', async () => {
  const ctx = await startTestAPI();

  const response = await fetch(`${ctx.url}/rpc/sessions/list`, {
    method: 'POST',
    headers: { [clientHeaderName]: 'test', 'content-type': 'application/json' },
    body: '{}',
  });

  expect(response.status).toBe(401);
});

test('it serves no memory store until the test sets one', async () => {
  const ctx = await startTestAPI();
  const laptop = await createDeviceSession(ctx.context, 'laptop');

  const read = buildTestClient(ctx.url, laptop.token).memory.readPinnedCore();

  await read.catch(() => {});

  expect(read).rejects.toMatchObject({ code: 'MEMORY_NOT_STARTED' });
});

test('it serves the memory store the test sets', async () => {
  const ctx = await startTestAPI();
  const laptop = await createDeviceSession(ctx.context, 'laptop');

  ctx.setMemory({
    retire: () => Promise.reject(new Error('no change runs here')),
    restore: () => Promise.reject(new Error('no change runs here')),
    undo: () => Promise.reject(new Error('no change runs here')),
    keep: () => Promise.reject(new Error('no change runs here')),
    pin: () => Promise.reject(new Error('no change runs here')),
    forget: () => Promise.reject(new Error('no change runs here')),
    forgetRetired: () => Promise.reject(new Error('no change runs here')),
    finishForgets: () => Promise.reject(new Error('no change runs here')),
    readItemIDMap: () => Promise.resolve(new Map()),
    proposals: {
      approve: () => Promise.reject(new Error('no answer runs here')),
      reject: () => Promise.reject(new Error('no answer runs here')),
      lapseProposal: () => Promise.reject(new Error('no lapse runs here')),
    },
    moments: {
      keep: () => Promise.reject(new Error('no change runs here')),
      edit: () => Promise.reject(new Error('no change runs here')),
      link: () => Promise.reject(new Error('no change runs here')),
      readMatches: () => Promise.resolve({ matches: [], next: null }),
      readView: () => Promise.resolve(null),
      readDestroyPreview: () => Promise.reject(new Error('no preview runs here')),
      beginDestroy: () => Promise.reject(new Error('no change runs here')),
      finishDestroy: () => Promise.reject(new Error('no change runs here')),
      readDestroyedSequence: () => Promise.resolve(null),
    },
    view: {
      readPage: () => Promise.resolve({ items: [], next: null }),
      readMatchingItems: () => Promise.resolve({ items: [], searchMode: 'keyword' }),
      readPinnedCore: () => Promise.resolve({ items: [], tokens: 0, budget: 750 }),
      readItem: () => Promise.resolve(null),
      readProposals: () => Promise.resolve([]),
      readForgetPreview: () => Promise.reject(new Error('no preview runs here')),
      readRetiredForgetPreview: () => Promise.reject(new Error('no preview runs here')),
      readForgetStatus: () => Promise.reject(new Error('no status read runs here')),
      async *readExport() {},
      readNotices: () => Promise.resolve([]),
    },
  });

  const core = await buildTestClient(ctx.url, laptop.token).memory.readPinnedCore();

  expect(core).toStrictEqual({ items: [], tokens: 0, budget: 750 });
});

test('it starts with no task and the test clock', async () => {
  const ctx = await startTestAPI();
  const tasks = await readTestTasks(ctx.context.log.writer);

  expect(tasks).toStrictEqual([]);
  expect(ctx.clock.now()).toBe(1_000_000);
});

test('it serves the API with the settings the test gives', async () => {
  const ctx = await startTestAPI({
    enrolmentCodeLifetimeMs: 60_000,
    sessionIdleMs: 3_600_000,
    refusalIntervalMs: 60_000,
    lastSeenIntervalMs: 1000,
    passkeyWindowMs: 600_000,
    readOnlyTokenHashes: [],
    isBackupEnabled: false,
    taskDirectory: [],
  });

  expect(ctx.context.settings).toStrictEqual({
    enrolmentCodeLifetimeMs: 60_000,
    sessionIdleMs: 3_600_000,
    refusalIntervalMs: 60_000,
    lastSeenIntervalMs: 1000,
    passkeyWindowMs: 600_000,
    readOnlyTokenHashes: [],
    isBackupEnabled: false,
    taskDirectory: [],
  });
});

test('it stops the server and removes the data directory once the test finishes', async () => {
  const ctx = await startTestAPI();

  onTestFinished(() => {
    expect(existsSync(ctx.dataDir)).toBeFalse();
    expect(fetch(`${ctx.url}/rpc/sessions/list`)).rejects.toThrow();
  });
});

test('it ends an open live stream before it stops the server, so the stream reads its end after the stop', async () => {
  const ctx = await startTestAPI();
  const laptop = await createDeviceSession(ctx.context, 'laptop');
  const stream = await buildTestClient(ctx.url, laptop.token).live.follow({});

  await stream.next();

  onTestFinished(async () => {
    const after = await stream.next();

    expect(after).toStrictEqual({ done: true, value: undefined });
  });
});

test('it reads back an action that the actions module created', async () => {
  const api = await startTestAPI();

  const ctx = { ...api, seed: buildSeeder(api) };

  const laptop = await createDeviceSession(ctx.context, 'laptop');
  const step = await ctx.seed.conversationStep();

  const queued = await queueTestAction(ctx.context, {
    step: step.claim,
    tool: 'test.send',
    actionHash: 'sha256:send-1',
    arguments: { to: 'team' },
    decision: { outcome: 'allow', stage: 4, rule: { id: 'test-rule', revision: 1 } },
  });

  const actions = await buildTestClient(ctx.url, laptop.token).tasks.readActions({
    taskID: 'conversation',
  });

  expect(actions).toStrictEqual({
    queued: [{ actionID: queued.actionID, tool: 'test.send' }],
    started: [],
  });
});

test('it runs the session cleanup the test sets for a forgotten record', async () => {
  const ctx = await startTestAPI();

  const cleanup = mock(() => Promise.resolve());

  ctx.setSessionCleanup(cleanup);

  const [message] = await writeRecords(ctx.context.log, [
    {
      kind: 'owner_message',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      erasable: { text: 'The locker code is 2291.', spans: [] },
    },
  ]);

  invariant(message);

  await runRecordForget(ctx.context, { thread: 'conversation', sequence: message.sequence });

  expect(cleanup).toHaveBeenCalledExactlyOnceWith({ recordSequence: message.sequence });
});
