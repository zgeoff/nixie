import { expect, expectTypeOf, onTestFinished, test } from 'bun:test';
import { start } from '@heynixie/core';
import type { CallResult, Decision, Policy, Worker } from '@heynixie/core';
import { manualClock } from '@heynixie/core/test-utils';
import { openLocalKeyRing } from '@heynixie/events';
import { openBusyReader } from '@heynixie/store-sqlite/test-utils';
import { waitFor } from '@zgeoff/testing';
import { garden } from './garden.ts';
import type { GardenOperations, SowInput } from './garden.ts';
import {
  createGardenPlace,
  installGarden,
  installGardenOrThrow,
  openGardenStore,
  readGardenFiles,
  startGarden,
  startRunningGarden,
  stopGardenImportPartway,
} from './start-garden.ts';
import type { GardenStart } from './start-garden.ts';

function setupTest() {
  const place = createGardenPlace();

  onTestFinished(() => place.remove());

  const clock = manualClock(Date.UTC(2026, 11, 16, 9));
  const installed = installGardenOrThrow(place, clock);

  const allowAll: Policy<GardenOperations> = {
    'garden.sow': () => ({ kind: 'allow' }),
    'garden.count': () => ({ kind: 'allow' }),
    'garden.erase': () => ({ kind: 'allow' }),
    'garden.sow-with-nettle': () => ({ kind: 'allow' }),
    'garden.sow-later': () => ({ kind: 'allow' }),
  };

  const startWith = async (settings: Omit<GardenStart, 'clock'>) => {
    const running = await startRunningGarden(place, { clock, ...settings });

    onTestFinished(() => running.stop());

    return running;
  };

  return {
    place,
    clock,
    allowAll,
    ...installed,
    startWith,
    startRaw: (settings: Omit<GardenStart, 'clock'>) => startGarden(place, { clock, ...settings }),
  };
}

test('#install records the installation and its actors, which start reads back', async () => {
  const ctx = setupTest();

  const running = await ctx.startWith({ policy: ctx.allowAll });

  expect({ installationID: running.installationID, actors: running.actors() }).toStrictEqual({
    installationID: ctx.installationID,
    actors: [ctx.owner, ctx.assistant],
  });
});

test('#install refuses a store that is already installed', () => {
  const ctx = setupTest();

  expect(installGarden(ctx.place, ctx.clock)).toStrictEqual({
    kind: 'refused',
    reason: 'already-installed',
    detail: `installation ${ctx.installationID} exists`,
  });
});

test('#start refuses a store that was never installed and closes it', async () => {
  const place = createGardenPlace();

  onTestFinished(() => place.remove());

  const started = await startGarden(place, { clock: manualClock(0), policy: {} });

  expect(started).toStrictEqual({
    kind: 'failed',
    step: 'check',
    error: 'not-installed: run install first',
    closed: ['store'],
  });
});

test('#install refuses a store that an import left part way, so a fresh install never finishes it', () => {
  const place = createGardenPlace();

  onTestFinished(() => place.remove());
  stopGardenImportPartway(place);

  const installed = installGarden(place, manualClock(0));

  expect(installed).toStrictEqual({
    kind: 'refused',
    reason: 'partial',
    detail:
      'the store holds tables but no installation, left by an install or import that stopped part way; move the file aside and check what it holds before you run again',
  });
});

test('#start refuses a store that an import left part way and closes it', async () => {
  const place = createGardenPlace();

  onTestFinished(() => place.remove());
  stopGardenImportPartway(place);

  const started = await startGarden(place, { clock: manualClock(0), policy: {} });

  expect(started).toStrictEqual({
    kind: 'failed',
    step: 'check',
    error:
      'partial: the store holds tables but no installation, left by an install or import that stopped part way; move the file aside and check what it holds before you run again',
    closed: ['store'],
  });
});

test('#start refuses a root key the log was not made with and closes the store', async () => {
  const ctx = setupTest();

  const started = await ctx.startRaw({ policy: ctx.allowAll, rootKey: new Uint8Array(32).fill(7) });

  expect(started).toStrictEqual({
    kind: 'failed',
    step: 'check',
    error: 'key-mismatched: the key ring does not open this log',
    closed: ['store'],
  });
});

test('#start refuses a policy rule for an operation no feature declares', async () => {
  const ctx = setupTest();
  const policy = { ...ctx.allowAll, 'garden.harvest': () => ({ kind: 'allow' as const }) };

  const started = await ctx.startRaw({ policy });

  expect(started).toStrictEqual({
    kind: 'failed',
    step: 'check',
    error: 'the policy has a rule for garden.harvest, which no feature declares',
    closed: ['store'],
  });
});

test('#start closes every handle the build opened when the build throws', async () => {
  const closedOrder: string[] = [];

  const started = await start(async (scope) => {
    await scope.open('lamp', () => ({ close: () => void closedOrder.push('lamp') }));
    await scope.open('kettle', () => ({ close: () => void closedOrder.push('kettle') }));

    throw new Error('the shed is locked');
  });

  expect({ started, closedOrder }).toStrictEqual({
    started: {
      kind: 'failed',
      step: 'build',
      error: 'the shed is locked',
      closed: ['kettle', 'lamp'],
    },
    closedOrder: ['kettle', 'lamp'],
  });
});

test('#stop closes the handles in reverse order, and a second stop returns the same shutdown', async () => {
  const ctx = setupTest();

  const running = await start(async (scope) => {
    const store = await scope.open('store', () => openGardenStore(ctx.place));

    await scope.open('lamp', () => ({ close: () => {} }));

    return {
      store,
      keyRing: openLocalKeyRing(ctx.place.rootKey),
      features: [],
      policy: {},
      clock: ctx.clock,
    };
  });

  const first = running.kind === 'running' ? await running.stop() : running;
  const second = running.kind === 'running' ? await running.stop() : running;

  expect({ first, second }).toStrictEqual({
    first: { closed: ['lamp', 'store'], abandoned: [], errors: [] },
    second: { closed: ['lamp', 'store'], abandoned: [], errors: [] },
  });
});

test('#call returns stopped after stop', async () => {
  const ctx = setupTest();

  const running = await ctx.startWith({ policy: ctx.allowAll });

  const client = running.client(ctx.owner, ['garden.sow']);

  await running.stop();

  const outcome = await client.call('garden.sow', { crop: 'bean' });

  expect(outcome).toStrictEqual({ kind: 'stopped' });
});

test('#stop answers a call still waiting on its policy with stopped, and writes nothing', async () => {
  const ctx = setupTest();

  const running = await ctx.startWith({
    policy: { ...ctx.allowAll, 'garden.sow': () => new Promise<Decision>(() => {}) },
  });

  const pending = running.client(ctx.owner, ['garden.sow']).call('garden.sow', { crop: 'bean' });

  await running.stop();

  const outcome = await pending;

  expect(outcome).toStrictEqual({ kind: 'stopped' });

  const reopened = await ctx.startWith({ policy: ctx.allowAll });

  expect(reopened.history({}).map((event) => event.kind)).toStrictEqual([]);
});

test('#call runs an allowed operation and records its event as the caller', async () => {
  const ctx = setupTest();

  const running = await ctx.startWith({ policy: ctx.allowAll });

  const result = await running
    .client(ctx.assistant, ['garden.sow'])
    .call('garden.sow', { crop: 'bean' });

  expect(result).toStrictEqual({ kind: 'done', value: { packetID: expect.any(String) } });

  expect(running.history({}).map((event) => [event.kind, event.actorID])).toStrictEqual([
    ['garden.sown', ctx.assistant.actorID],
  ]);
});

test('#call denies an operation that has no policy rule, and records only the denial', async () => {
  const ctx = setupTest();

  const running = await ctx.startWith({ policy: { 'garden.count': () => ({ kind: 'allow' }) } });

  const result = await running
    .client(ctx.assistant, ['garden.sow'])
    .call('garden.sow', { crop: 'bean' });

  expect(result).toStrictEqual({ kind: 'denied', reason: 'no policy rule allows garden.sow' });

  const count = await running.client(ctx.owner, ['garden.count']).call('garden.count', {});

  expect(count).toStrictEqual({ kind: 'done', value: 0 });

  expect(running.history({}).map((event) => [event.kind, event.open])).toStrictEqual([
    ['core.denied', { operation: 'garden.sow' }],
  ]);
});

// JSON.parse stands in for a rule written in plain JavaScript, which can return anything.
test.each([
  [
    'throws',
    () => {
      throw new Error('the rule broke');
    },
    'the policy failed: the rule broke',
  ],
  [
    'rejects',
    () => Promise.reject(new Error('the rule broke')),
    'the policy failed: the rule broke',
  ],
  ['returns nothing', () => JSON.parse('null'), 'the policy gave no decision'],
  ['returns the word allow', () => JSON.parse('"allow"'), 'the policy gave no decision'],
] satisfies [string, NonNullable<Policy<GardenOperations>['garden.sow']>, string][])(
  '#call denies when the rule %s',
  async (_name, rule, reason) => {
    const ctx = setupTest();

    const running = await ctx.startWith({ policy: { ...ctx.allowAll, 'garden.sow': rule } });

    const result = await running
      .client(ctx.owner, ['garden.sow', 'garden.count'])
      .call('garden.sow', { crop: 'bean' });

    expect(result).toStrictEqual({ kind: 'denied', reason });

    const count = await running.client(ctx.owner, ['garden.count']).call('garden.count', {});

    expect(count).toStrictEqual({ kind: 'done', value: 0 });
  },
);

test('#call denies when the rule runs past the policy timeout', async () => {
  const ctx = setupTest();

  const running = await ctx.startWith({
    policy: { ...ctx.allowAll, 'garden.sow': () => new Promise<Decision>(() => {}) },
    policyTimeoutMs: 20,
  });

  const result = await running
    .client(ctx.owner, ['garden.sow'])
    .call('garden.sow', { crop: 'bean' });

  expect(result).toStrictEqual({ kind: 'denied', reason: 'the policy took longer than 20 ms' });
});

test('#call denies when the rule tries to change the input it judges', async () => {
  const ctx = setupTest();

  const running = await ctx.startWith({
    policy: {
      ...ctx.allowAll,
      'garden.sow': (call) => {
        Object.assign(call.input, { crop: 'nettle' });

        return { kind: 'allow' };
      },
    },
  });

  const result = await running
    .client(ctx.owner, ['garden.sow'])
    .call('garden.sow', { crop: 'bean' });

  expect(result).toMatchObject({
    kind: 'denied',
    reason: expect.stringContaining('the policy failed'),
  });
});

test('#call runs the input as the policy saw it, not as the caller changed it afterwards', async () => {
  const ctx = setupTest();
  const decision = Promise.withResolvers<Decision>();

  const running = await ctx.startWith({
    policy: { ...ctx.allowAll, 'garden.sow': () => decision.promise },
  });

  const input = { crop: 'bean' };
  const pending = running.client(ctx.owner, ['garden.sow']).call('garden.sow', input);

  input.crop = 'nettle';

  decision.resolve({ kind: 'allow' });

  const outcome = await pending;

  expect(outcome).toStrictEqual({ kind: 'done', value: { packetID: expect.any(String) } });
});

test('#call refuses an operation outside the grant, even when the type check is bypassed', async () => {
  const ctx = setupTest();

  const running = await ctx.startWith({ policy: ctx.allowAll });

  const client = running.client(ctx.assistant, ['garden.count']);

  const result: unknown = await Reflect.apply(client.call, client, [
    'garden.sow',
    { crop: 'bean' },
  ]);

  expect(result).toStrictEqual({ kind: 'out-of-scope', operation: 'garden.sow' });
});

test('#client refuses an actor that was never installed and one claiming another role', async () => {
  const ctx = setupTest();

  const running = await ctx.startWith({ policy: ctx.allowAll });

  expect(() =>
    running.client({ actorID: crypto.randomUUID(), role: 'owner' }, ['garden.count']),
  ).toThrow('installed actor');

  expect(() =>
    running.client({ actorID: ctx.assistant.actorID, role: 'owner' }, ['garden.count']),
  ).toThrow('installed actor');
});

test.each([
  ['input the operation refuses', { seeds: 3 }, 'send { crop } with the crop to sow'],
  [
    'input that is not plain JSON',
    { crop: 'bean', sownAt: new Date(0) },
    'send plain JSON data: $.sownAt is not a plain object',
  ],
])('#call returns invalid for %s and writes nothing', async (_name, input, issue) => {
  const ctx = setupTest();

  const running = await ctx.startWith({ policy: ctx.allowAll });

  const client = running.client(ctx.owner, ['garden.sow']);

  const result: unknown = await Reflect.apply(client.call, client, ['garden.sow', input]);

  expect(result).toStrictEqual({ kind: 'invalid', issue });
  expect(running.history({})).toStrictEqual([]);
});

test('#call rolls back the writes of an operation that throws, and records the failure', async () => {
  const ctx = setupTest();

  const running = await ctx.startWith({ policy: ctx.allowAll });

  const result = await running
    .client(ctx.owner, ['garden.sow'])
    .call('garden.sow', { crop: 'nettle' });

  expect(result).toStrictEqual({ kind: 'failed', reason: 'nettles sting the planter' });
  expect(running.history({}).map((event) => event.kind)).toStrictEqual(['core.call-failed']);
});

test('#call refuses an operation run that returns a promise, and rolls back its writes', async () => {
  const ctx = setupTest();

  const running = await ctx.startWith({ policy: ctx.allowAll });

  const result = await running
    .client(ctx.owner, ['garden.sow-later'])
    .call('garden.sow-later', { crop: 'bean' });

  expect(result).toStrictEqual({
    kind: 'failed',
    reason: 'run synchronously: return a value, not a promise',
  });

  expect(running.history({}).map((event) => event.kind)).toStrictEqual(['core.call-failed']);
});

test('#attempt rolls back only the nested writes when the nested work throws', async () => {
  const ctx = setupTest();

  const running = await ctx.startWith({ policy: ctx.allowAll });

  const result = await running
    .client(ctx.owner, ['garden.sow-with-nettle'])
    .call('garden.sow-with-nettle', { crop: 'bean' });

  expect(result).toStrictEqual({ kind: 'done', value: 'threw' });

  const count = await running.client(ctx.owner, ['garden.count']).call('garden.count', {});

  expect(count).toStrictEqual({ kind: 'done', value: 1 });
});

test('#call holds an operation, writes only the held event, and lists the hold with its input', async () => {
  const ctx = setupTest();

  const running = await ctx.startWith({
    policy: {
      ...ctx.allowAll,
      'garden.sow': () => ({ kind: 'hold', reason: 'the owner picks crops' }),
    },
  });

  const result = await running
    .client(ctx.assistant, ['garden.sow'])
    .call('garden.sow', { crop: 'bean' });

  expect(result).toStrictEqual({
    kind: 'held',
    holdID: expect.any(String),
    reason: 'the owner picks crops',
  });

  expect(running.holds()).toStrictEqual([
    {
      holdID: result.kind === 'held' ? result.holdID : '',
      actor: ctx.assistant,
      operation: 'garden.sow',
      input: { crop: 'bean' },
      reason: 'the owner picks crops',
      atMs: ctx.clock.now(),
    },
  ]);

  expect(running.history({}).map((event) => [event.kind, event.open])).toStrictEqual([
    ['core.held', { operation: 'garden.sow', actorRole: 'assistant' }],
  ]);
});

test('#settle approves a hold once, running it as the actor who asked', async () => {
  const ctx = setupTest();

  const running = await ctx.startWith({
    policy: { ...ctx.allowAll, 'garden.sow': () => ({ kind: 'hold', reason: 'ask' }) },
  });

  const held = await running
    .client(ctx.assistant, ['garden.sow'])
    .call('garden.sow', { crop: 'bean' });

  const holdID = held.kind === 'held' ? held.holdID : '';

  const settlement = await running.settle(ctx.owner, holdID, 'approve');

  expect(settlement).toStrictEqual({ kind: 'done', value: { packetID: expect.any(String) } });
  expect(running.holds()).toStrictEqual([]);

  expect(running.history({}).map((event) => [event.kind, event.actorID])).toStrictEqual([
    ['core.held', ctx.assistant.actorID],
    ['garden.sown', ctx.assistant.actorID],
    ['core.settled', ctx.owner.actorID],
  ]);
});

test('#settle lets exactly one of two concurrent approvals run the hold', async () => {
  const ctx = setupTest();

  const running = await ctx.startWith({
    policy: { ...ctx.allowAll, 'garden.sow': () => ({ kind: 'hold', reason: 'ask' }) },
  });

  const held = await running
    .client(ctx.assistant, ['garden.sow'])
    .call('garden.sow', { crop: 'bean' });

  const holdID = held.kind === 'held' ? held.holdID : '';

  const settlements = await Promise.all([
    running.settle(ctx.owner, holdID, 'approve'),
    running.settle(ctx.owner, holdID, 'approve'),
    running.settle(ctx.owner, holdID, 'reject'),
  ]);

  expect(settlements).toStrictEqual([
    { kind: 'done', value: { packetID: expect.any(String) } },
    { kind: 'already-settled', verdict: 'approve' },
    { kind: 'already-settled', verdict: 'approve' },
  ]);

  const count = await running.client(ctx.owner, ['garden.count']).call('garden.count', {});

  expect(count).toStrictEqual({ kind: 'done', value: 1 });
});

test('#settle rejects a hold without running it', async () => {
  const ctx = setupTest();

  const running = await ctx.startWith({
    policy: { ...ctx.allowAll, 'garden.sow': () => ({ kind: 'hold', reason: 'ask' }) },
  });

  const held = await running
    .client(ctx.assistant, ['garden.sow'])
    .call('garden.sow', { crop: 'bean' });

  const holdID = held.kind === 'held' ? held.holdID : '';

  const settlement = await running.settle(ctx.owner, holdID, 'reject');

  expect(settlement).toStrictEqual({ kind: 'rejected' });

  expect(running.history({}).map((event) => [event.kind, event.open])).toStrictEqual([
    ['core.held', { operation: 'garden.sow', actorRole: 'assistant' }],
    ['core.settled', { operation: 'garden.sow', verdict: 'reject', outcome: 'rejected' }],
  ]);
});

test('#settle refuses an actor without the owner role and leaves the hold pending', async () => {
  const ctx = setupTest();

  const running = await ctx.startWith({
    policy: { ...ctx.allowAll, 'garden.sow': () => ({ kind: 'hold', reason: 'ask' }) },
  });

  const held = await running
    .client(ctx.assistant, ['garden.sow'])
    .call('garden.sow', { crop: 'bean' });

  const holdID = held.kind === 'held' ? held.holdID : '';

  const settlement = await running.settle(ctx.assistant, holdID, 'approve');

  expect(settlement).toStrictEqual({ kind: 'not-owner' });
  expect(running.holds().map((hold) => hold.holdID)).toStrictEqual([holdID]);
});

test('#settle returns not-found for a hold that does not exist', async () => {
  const ctx = setupTest();

  const running = await ctx.startWith({ policy: ctx.allowAll });
  const settlement = await running.settle(ctx.owner, crypto.randomUUID(), 'approve');

  expect(settlement).toStrictEqual({ kind: 'not-found' });
});

test('#settle records a failed run once, rolls back its writes, and refuses a second approval', async () => {
  const ctx = setupTest();

  const running = await ctx.startWith({
    policy: { ...ctx.allowAll, 'garden.sow': () => ({ kind: 'hold', reason: 'ask' }) },
  });

  const held = await running
    .client(ctx.assistant, ['garden.sow'])
    .call('garden.sow', { crop: 'nettle' });

  const holdID = held.kind === 'held' ? held.holdID : '';

  const first = await running.settle(ctx.owner, holdID, 'approve');
  const second = await running.settle(ctx.owner, holdID, 'approve');

  expect({ first, second }).toStrictEqual({
    first: { kind: 'failed', reason: 'nettles sting the planter' },
    second: { kind: 'already-settled', verdict: 'approve' },
  });

  expect(running.history({}).map((event) => [event.kind, event.open])).toStrictEqual([
    ['core.held', { operation: 'garden.sow', actorRole: 'assistant' }],
    ['core.settled', { operation: 'garden.sow', verdict: 'approve', outcome: 'failed' }],
  ]);
});

test('#settle approves a hold once after a restart', async () => {
  const ctx = setupTest();

  const policy: Policy<GardenOperations> = {
    ...ctx.allowAll,
    'garden.sow': () => ({ kind: 'hold', reason: 'ask' }),
  };

  const before = await ctx.startWith({ policy });

  const held = await before
    .client(ctx.assistant, ['garden.sow'])
    .call('garden.sow', { crop: 'bean' });

  const holdID = held.kind === 'held' ? held.holdID : '';

  await before.stop();

  const after = await ctx.startWith({ policy });

  const settlements = [
    await after.settle(ctx.owner, holdID, 'approve'),
    await after.settle(ctx.owner, holdID, 'approve'),
  ];

  expect(settlements).toStrictEqual([
    { kind: 'done', value: { packetID: expect.any(String) } },
    { kind: 'already-settled', verdict: 'approve' },
  ]);

  const count = await after.client(ctx.owner, ['garden.count']).call('garden.count', {});

  expect(count).toStrictEqual({ kind: 'done', value: 1 });
});

test('#settle finds nothing to approve once the held input is erased', async () => {
  const ctx = setupTest();

  const running = await ctx.startWith({
    policy: { ...ctx.allowAll, 'garden.sow': () => ({ kind: 'hold', reason: 'ask' }) },
  });

  const held = await running
    .client(ctx.assistant, ['garden.sow'])
    .call('garden.sow', { crop: 'bean' });

  const holdID = held.kind === 'held' ? held.holdID : '';

  await running
    .client(ctx.owner, ['garden.erase'])
    .call('garden.erase', { type: 'hold', id: holdID });

  const settlement = await running.settle(ctx.owner, holdID, 'approve');

  expect(settlement).toStrictEqual({ kind: 'not-found' });
  expect(running.holds()).toStrictEqual([]);

  expect(running.history({}).map((event) => [event.kind, event.payload.kind])).toStrictEqual([
    ['core.held', 'erased'],
    ['events.erased', 'present'],
  ]);
});

test('#settle returns invalid for a held operation whose feature the build leaves out', async () => {
  const ctx = setupTest();

  const before = await ctx.startWith({
    policy: { ...ctx.allowAll, 'garden.sow': () => ({ kind: 'hold', reason: 'ask' }) },
  });

  const held = await before
    .client(ctx.assistant, ['garden.sow'])
    .call('garden.sow', { crop: 'bean' });

  const holdID = held.kind === 'held' ? held.holdID : '';

  await before.stop();

  const without = await start(async (scope) => {
    const store = await scope.open('store', () => openGardenStore(ctx.place));

    return {
      store,
      keyRing: openLocalKeyRing(ctx.place.rootKey),
      features: [],
      policy: {},
      clock: ctx.clock,
    };
  });

  const running = without.kind === 'running' ? without : null;

  onTestFinished(() => running?.stop());

  const settlement = await running?.settle(ctx.owner, holdID, 'approve');

  expect(settlement).toStrictEqual({ kind: 'invalid', issue: 'garden.sow is not installed' });
});

test('#start runs each worker pass once at start, and idle waits for it', async () => {
  const ctx = setupTest();

  const weeder: Worker = {
    name: 'weeder',
    everyMs: 60_000,
    run: async (work) => {
      await Promise.resolve();

      work.transaction((tx) =>
        tx.append({ kind: 'garden.weeded', subject: { type: 'bed', id: 'north' }, payload: {} }),
      );
    },
  };

  const running = await ctx.startWith({ policy: ctx.allowAll, options: { weeder } });

  await running.idle();

  expect(running.history({}).map((event) => [event.kind, event.actorID])).toStrictEqual([
    ['garden.weeded', 'system/garden'],
  ]);
});

test('#idle waits for the pass that advancing the clock made due', async () => {
  const ctx = setupTest();

  const weeder: Worker = {
    name: 'weeder',
    everyMs: 60_000,
    run: async (work) => {
      await Promise.resolve();

      work.transaction((tx) =>
        tx.append({ kind: 'garden.weeded', subject: { type: 'bed', id: 'north' }, payload: {} }),
      );
    },
  };

  const running = await ctx.startWith({ policy: ctx.allowAll, options: { weeder } });

  await running.idle();

  ctx.clock.advance(60_000);

  await running.idle();

  expect(running.history({}).map((event) => event.kind)).toStrictEqual([
    'garden.weeded',
    'garden.weeded',
  ]);
});

test('#start records a failing worker pass and keeps the worker running', async () => {
  const ctx = setupTest();

  const weeder: Worker = {
    name: 'weeder',
    everyMs: 60_000,
    run: () => Promise.reject(new Error('the hoe broke')),
  };

  const running = await ctx.startWith({ policy: ctx.allowAll, options: { weeder } });

  await running.idle();

  ctx.clock.advance(60_000);

  await running.idle();

  expect(running.history({}).map((event) => [event.kind, event.open])).toStrictEqual([
    ['core.worker-failed', { worker: 'garden/weeder' }],
    ['core.worker-failed', { worker: 'garden/weeder' }],
  ]);
});

test('#stop waits for a running worker pass before it closes the store', async () => {
  const ctx = setupTest();
  const finished = Promise.withResolvers<undefined>();

  const weeder: Worker = {
    name: 'weeder',
    everyMs: 60_000,
    run: async (work) => {
      await finished.promise;

      work.transaction((tx) =>
        tx.append({ kind: 'garden.weeded', subject: { type: 'bed', id: 'north' }, payload: {} }),
      );
    },
  };

  const running = await ctx.startWith({ policy: ctx.allowAll, options: { weeder } });

  const stopping = running.stop();

  finished.resolve(undefined);

  const shutdown = await stopping;

  expect(shutdown).toStrictEqual({ closed: ['store'], abandoned: [], errors: [] });

  const after = await ctx.startWith({ policy: ctx.allowAll });

  expect(after.history({}).map((event) => event.kind)).toStrictEqual(['garden.weeded']);
});

test('#stop abandons a worker pass that outlives the stop timeout, and still closes the store', async () => {
  const ctx = setupTest();

  const weeder: Worker = {
    name: 'weeder',
    everyMs: 60_000,
    run: () => new Promise<void>(() => {}),
  };

  const running = await ctx.startWith({
    policy: ctx.allowAll,
    options: { weeder },
    stopTimeoutMs: 20,
  });

  const shutdown = await running.stop();

  expect(shutdown).toStrictEqual({ closed: ['store'], abandoned: ['garden/weeder'], errors: [] });
});

test('#client types each call from the grant, and the policy types each rule from its operation', async () => {
  const ctx = setupTest();

  const policy: Policy<GardenOperations> = {
    ...ctx.allowAll,
    'garden.sow': (call) => {
      expectTypeOf(call.input).toEqualTypeOf<SowInput>();

      return { kind: 'allow' };
    },
  };

  const running = await ctx.startWith({ policy });

  const client = running.client(ctx.owner, ['garden.sow']);

  const result = await client.call('garden.sow', { crop: 'bean' });

  expectTypeOf<Parameters<typeof client.call>>().toEqualTypeOf<
    [operation: 'garden.sow', input: SowInput]
  >();

  expectTypeOf(result).toEqualTypeOf<CallResult<{ packetID: string }>>();
  expectTypeOf<keyof typeof policy>().toEqualTypeOf<keyof GardenOperations>();

  expect(result).toStrictEqual({ kind: 'done', value: { packetID: expect.any(String) } });
});

test('#start scrubs the store before it admits a call, and each erasure scrubs again after it commits', async () => {
  const ctx = setupTest();
  const scrubs: string[] = [];

  const started = await start(async (scope) => {
    const store = await scope.open('store', () => openGardenStore(ctx.place));

    const counted = {
      transaction: store.transaction.bind(store),
      readCatalog: store.readCatalog.bind(store),
      close: store.close.bind(store),
      scrub: () => {
        scrubs.push('scrub');
        store.scrub();
      },
    };

    return {
      store: counted,
      keyRing: openLocalKeyRing(ctx.place.rootKey),
      features: [garden()] as const,
      policy: ctx.allowAll,
      clock: ctx.clock,
    };
  });

  const running = started.kind === 'running' ? started : null;

  onTestFinished(() => running?.stop());

  const scrubsAtStart = [...scrubs];

  const sown = await running
    ?.client(ctx.owner, ['garden.sow'])
    .call('garden.sow', { crop: 'bean' });

  const packetID = sown?.kind === 'done' ? sown.value.packetID : '';

  await running
    ?.client(ctx.owner, ['garden.erase'])
    .call('garden.erase', { type: 'packet', id: packetID });

  expect({ scrubsAtStart, scrubs }).toStrictEqual({
    scrubsAtStart: ['scrub'],
    scrubs: ['scrub', 'scrub'],
  });
});

test('#cleanup reports a failed scrub as pending, and a retry clears it with no further call', async () => {
  const ctx = setupTest();
  const failures = ['the write-ahead log is busy', 'the write-ahead log is busy'];

  const started = await start(async (scope) => {
    const store = await scope.open('store', () => openGardenStore(ctx.place));

    const busy = {
      transaction: store.transaction.bind(store),
      readCatalog: store.readCatalog.bind(store),
      close: store.close.bind(store),
      scrub: () => {
        const failure = failures.shift();

        if (failure !== undefined) {
          throw new Error(failure);
        }

        store.scrub();
      },
    };

    return {
      store: busy,
      keyRing: openLocalKeyRing(ctx.place.rootKey),
      features: [garden()] as const,
      policy: ctx.allowAll,
      clock: ctx.clock,
    };
  });

  const running = started.kind === 'running' ? started : null;

  onTestFinished(() => running?.stop());

  const atStart = running?.cleanup();

  const clean = await waitFor(() => {
    const cleanup = running?.cleanup();

    if (cleanup?.kind !== 'clean') {
      throw new Error(`the cleanup is still ${cleanup?.kind}`);
    }

    return cleanup;
  });

  expect({ atStart, clean }).toStrictEqual({
    atStart: {
      kind: 'pending',
      sinceMs: ctx.clock.now(),
      attempts: 1,
      lastError: 'the write-ahead log is busy',
    },
    clean: { kind: 'clean' },
  });
});

test('#stop scrubs a pending cleanup once more before it closes the store', async () => {
  const ctx = setupTest();
  const reader = { holdsLog: true };
  const steps: string[] = [];

  const started = await start(async (scope) => {
    const busy = await scope.open('store', () => {
      const store = openGardenStore(ctx.place);

      return Promise.resolve({
        transaction: store.transaction.bind(store),
        readCatalog: store.readCatalog.bind(store),
        close: () => {
          steps.push('closed');
          store.close();
        },
        scrub: () => {
          if (reader.holdsLog) {
            steps.push('scrub failed');
            throw new Error('the write-ahead log is busy');
          }

          store.scrub();
          steps.push('scrubbed');
        },
      });
    });

    return {
      store: busy,
      keyRing: openLocalKeyRing(ctx.place.rootKey),
      features: [garden()] as const,
      policy: ctx.allowAll,
      clock: ctx.clock,
    };
  });

  const running = started.kind === 'running' ? started : null;

  reader.holdsLog = false;

  const shutdown = await running?.stop();

  expect({ shutdown, steps }).toStrictEqual({
    shutdown: { closed: ['store'], abandoned: [], errors: [] },
    steps: ['scrub failed', 'scrubbed', 'closed'],
  });
});

test('#cleanup clears erased text from the files once a busy reader lets go, with no call or stop', async () => {
  const ctx = setupTest();

  const running = await ctx.startWith({ policy: ctx.allowAll });

  const sown = await running
    .client(ctx.owner, ['garden.sow'])
    .call('garden.sow', { crop: 'feverfew-a91c' });

  const packetID = sown.kind === 'done' ? sown.value.packetID : '';
  const reader = openBusyReader(ctx.place.dataPath);
  const held = { released: false };

  onTestFinished(() => {
    if (!held.released) {
      reader.release();
    }
  });

  await running
    .client(ctx.owner, ['garden.erase'])
    .call('garden.erase', { type: 'packet', id: packetID });

  const whileHeld = {
    cleanup: running.cleanup().kind,
    onDisk: readGardenFiles(ctx.place).includes('feverfew-a91c'),
  };

  reader.release();

  held.released = true;

  await waitFor(() => {
    if (running.cleanup().kind !== 'clean') {
      throw new Error('the erased packet is still waiting for its scrub');
    }
  });

  expect({ whileHeld, onDisk: readGardenFiles(ctx.place).includes('feverfew-a91c') }).toStrictEqual(
    {
      whileHeld: { cleanup: 'pending', onDisk: true },
      onDisk: false,
    },
  );
});
