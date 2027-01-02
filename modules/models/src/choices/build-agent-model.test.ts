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

  const choices = new Map<
    string,
    { readonly override: string | null; readonly preference: string | null }
  >();

  const askedFor: unknown[] = [];

  const build = (chosen: ReadModel<unknown> | null, isHostReady = true) =>
    buildAgentModel(
      {
        readModel: (_wired, asked) => {
          askedFor.push(asked);

          return Promise.resolve(chosen);
        },
        wakesOn: ['models.connection'],
        noteRequestEnded: () => Promise.resolve(),
        runRecorder: () => Promise.resolve(null),
        onRequestSent: null,
      },
      {
        readAgentModels: (_wired, inboxID) => Promise.resolve(choices.get(inboxID) ?? null),
        askRoles: [
          {
            feature: 'garden',
            role: 'call-summary',
            purpose: 'call-summary',
            choice: 'conversation',
          },
          { feature: 'garden', role: 'bed-line', purpose: 'activity', choice: 'small' },
        ],
        readSandboxHost: () => ({ isReady: isHostReady }),
        alsoWakesOn: ['rules.rule'],
        log: () => {},
      },
    );

  const read = <T>(work: Parameters<typeof testHost.host.readPorts<T>>[0]) =>
    testHost.host.readPorts(work);

  return { ready, waiting, choices, askedFor, build, read };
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

test('it runs a thread on the chosen model once that is ready', async () => {
  const ctx = await setupTest();

  const models = ctx.build(ctx.ready);

  const read = await ctx.read((wired) =>
    models.readModel(wired, { feature: 'conversation', threadID: 'thread-1' }),
  );

  expect(read).toStrictEqual(ctx.ready);
});

test('it has a thread wait for the sandbox host, or for what its model waits for', async () => {
  const ctx = await setupTest();

  const asked = { feature: 'conversation', threadID: 'thread-1' };

  const noHost = await ctx.read((wired) => ctx.build(ctx.ready, false).readModel(wired, asked));
  const waits = await ctx.read((wired) => ctx.build(ctx.waiting).readModel(wired, asked));

  const stopped = ctx.build({ ...ctx.waiting, requiresNewTurn: true, text: 'Start again.' });

  const ended = await ctx.read((wired) => stopped.readModel(wired, asked));

  expect([noHost, waits, ended]).toStrictEqual([
    { kind: 'sandbox-host' },
    { kind: 'model', provider: 'orchard', text: 'The orchard is not connected.' },
    { kind: 'model', provider: 'orchard', text: 'Start again.', requiresNewTurn: true },
  ]);
});

test('it wakes on what it knows and on what the distribution adds', async () => {
  const ctx = await setupTest();

  expect(ctx.build(ctx.ready).wakesOn).toStrictEqual(['models.connection', 'rules.rule']);
});

test('it sends an ask of a named role to its own model, and refuses unregistered roles and callers', async () => {
  const ctx = await setupTest();

  const models = ctx.build(ctx.ready);

  await ctx.read(async (wired) => {
    await models.asks?.readModel(wired, 'garden', 'call-summary');
    await models.asks?.readModel(wired, 'garden', 'constructor');
    await models.asks?.readModel(wired, 'tools', 'call-summary');
  });

  expect(ctx.askedFor).toStrictEqual([{ role: 'conversation', purpose: 'call-summary' }]);
});

test('it reads each inbox override before its agent preference and uses the default when both are empty', async () => {
  const ctx = await setupTest();

  const models = ctx.build(ctx.ready);

  ctx.choices.set('dock-inbox', { override: 'swift', preference: 'steady' });
  ctx.choices.set('garden-inbox', { override: null, preference: 'steady' });
  ctx.choices.set('attic-inbox', { override: null, preference: null });

  await ctx.read(async (wired) => {
    for (const threadID of ['dock-inbox', 'garden-inbox', 'attic-inbox']) {
      await models.readModel(wired, { feature: 'conversation', threadID });
    }
  });

  expect(ctx.askedFor).toStrictEqual([
    { agentModel: 'swift', inTurn: undefined },
    { agentModel: 'steady', inTurn: undefined },
    { role: 'conversation', inTurn: undefined },
  ]);
});
