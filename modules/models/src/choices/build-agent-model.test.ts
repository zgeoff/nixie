import { expect, test } from 'bun:test';
import { startTestHost } from '@heynixie/kernel/test-utils';
import type { ReadModel } from '../types.ts';
import { buildAgentModel } from './build-agent-model.ts';

async function setupTest() {
  const testHost = await startTestHost({ features: [] });

  const ready = {
    kind: 'ready',
    provider: 'orchard',
    choice: { provider: 'orchard', model: 'pear-1', effort: 'low' },
    profile: {
      api: 'anthropic-messages',
      model: 'pear-1',
      baseURL: 'https://orchard.test',
      credential: { kind: 'api_key' },
      effort: 'low',
      cacheLifetime: 'short',
    },
    isPriced: true,
    model: 'pear-1',
    contextWindow: 100_000,
    reaches: [{ origin: 'https://orchard.test' }],
    send: () => Promise.reject(new Error('the test sends nothing')),
  } as const;

  const waiting = {
    kind: 'waiting',
    provider: 'orchard',
    reason: 'not-connected',
    text: 'The orchard is not connected.',
  } as const;

  const task = { hasLimit: true };

  const build = (chosen: ReadModel<unknown> | null, isHostReady = true) =>
    buildAgentModel(
      {
        readModel: () => Promise.resolve(chosen),
        wakesOn: ['models.provider'],
        noteRequestEnded: () => Promise.resolve(),
        runRecorder: () => Promise.resolve(null),
        onRequestSent: null,
      },
      {
        tasks: { feature: 'tasks', needsPrice: () => Promise.resolve(task.hasLimit) },
        readSandboxHost: () => ({ isReady: isHostReady }),
        alsoWakesOn: ['rules.rule'],
        log: () => {},
      },
    );

  const read = <T>(work: Parameters<typeof testHost.host.readPorts<T>>[0]) =>
    testHost.host.readPorts(work);

  return { ready, waiting, task, build, read };
}

test('it asks the model for small requests, and none while that is off, waits, or has no sandbox host', async () => {
  const ctx = await setupTest();

  const built = [
    ctx.build(ctx.ready),
    ctx.build(null),
    ctx.build(ctx.waiting),
    ctx.build(ctx.ready, false),
  ];

  const asked: unknown[] = [];

  await ctx.read(async (wired) => {
    for (const model of built) {
      const read = await model.asks?.readModel(wired, 'garden', 'bed-line');

      asked.push(read);
    }
  });

  expect(asked).toStrictEqual([ctx.ready, null, null, null]);
});

test.each([
  { name: 'a task on a priced model', feature: 'tasks', isPriced: true, kind: 'ready' },
  {
    name: 'a task with a dollar limit on another',
    feature: 'tasks',
    isPriced: false,
    kind: 'model',
  },
  { name: 'the conversation on another', feature: 'conversation', isPriced: false, kind: 'ready' },
])('it answers $kind for $name', async (row) => {
  const ctx = await setupTest();

  const models = ctx.build({ ...ctx.ready, isPriced: row.isPriced });

  const read = await ctx.read((wired) =>
    models.readModel(wired, { feature: row.feature, threadID: 'thread-1' }),
  );

  expect(read.kind).toBe(row.kind);
});

test('it runs a task with no dollar limit on a model with no known price', async () => {
  const ctx = await setupTest();

  ctx.task.hasLimit = false;

  const models = ctx.build({ ...ctx.ready, isPriced: false });

  const read = await ctx.read((wired) =>
    models.readModel(wired, { feature: 'tasks', threadID: 'thread-1' }),
  );

  expect(read.kind).toBe('ready');
});

test('it has a thread wait for the sandbox host, or for what its model waits for', async () => {
  const ctx = await setupTest();

  const asked = { feature: 'conversation', threadID: 'thread-1' };

  const noHost = await ctx.read((wired) => ctx.build(ctx.ready, false).readModel(wired, asked));
  const waits = await ctx.read((wired) => ctx.build(ctx.waiting).readModel(wired, asked));

  expect([noHost, waits]).toStrictEqual([
    { kind: 'sandbox-host' },
    { kind: 'model', provider: 'orchard', text: 'The orchard is not connected.' },
  ]);
});

test('it wakes on what it knows and on what the distribution adds', async () => {
  const ctx = await setupTest();

  expect(ctx.build(ctx.ready).wakesOn).toStrictEqual(['models.provider', 'rules.rule']);
});
