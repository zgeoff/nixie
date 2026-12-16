import { expect, expectTypeOf, onTestFinished, test } from 'bun:test';
import { start } from '@heynixie/core';
import type {
  CallContext,
  CallResult,
  Decision,
  Policy,
  PrepareScope,
  Worker,
} from '@heynixie/core';
import { manualClock } from '@heynixie/core/test-utils';
import { openLocalKeyRing } from '@heynixie/events';
import { openBusyReader } from '@heynixie/store-sqlite/test-utils';
import { waitFor } from '@zgeoff/testing';
import { garden } from './garden.ts';
import type { GardenOperations, SowInput } from './garden.ts';
import {
  createGardenPlace,
  createPrepareGate,
  damageGardenPayload,
  dropGardenEvent,
  installGarden,
  installGardenAgainstRacer,
  installGardenOrThrow,
  leaveGardenStorePartial,
  loseGardenOwners,
  openGardenStore,
  readGardenFiles,
  readHoldTables,
  readSealedPayload,
  requireDone,
  requireHoldID,
  sowGardenPacket,
  stageGardenImport,
  staleGardenProjections,
  startGarden,
  startRunningGarden,
} from './start-garden.ts';
import type { GardenStart } from './start-garden.ts';

function setupTest() {
  const place = createGardenPlace();

  onTestFinished(() => {
    place.remove();
  });

  const clock = manualClock(Date.UTC(2026, 11, 16, 9));
  const installed = installGardenOrThrow(place, clock);

  const allowAll: Policy<GardenOperations> = {
    'garden.sow': () => ({ kind: 'allow' }),
    'garden.count': () => ({ kind: 'allow' }),
    'garden.erase': () => ({ kind: 'allow' }),
    'garden.sow-with-nettle': () => ({ kind: 'allow' }),
    'garden.sow-later': () => ({ kind: 'allow' }),
    'garden.stamp': () => ({ kind: 'allow' }),
    'garden.read-payload': () => ({ kind: 'allow' }),
    'garden.fingerprint': () => ({ kind: 'allow' }),
    'garden.erase-in-attempt': () => ({ kind: 'allow' }),
    'garden.sow-in-attempt': () => ({ kind: 'allow' }),
    'garden.sow-prepared': () => ({ kind: 'allow' }),
    'garden.copy-prepared': () => ({ kind: 'allow' }),
    'garden.sow-with-photo': () => ({ kind: 'allow' }),
    'garden.read-photo': () => ({ kind: 'allow' }),
    'garden.withdraw': () => ({ kind: 'allow' }),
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

  onTestFinished(() => {
    place.remove();
  });

  const started = await startGarden(place, { clock: manualClock(0), policy: {} });

  expect(started).toStrictEqual({
    kind: 'failed',
    step: 'check',
    error: 'not-installed: run install first',
    closed: ['store'],
  });
});

test('#install refuses a store that holds tables but no installation', () => {
  const place = createGardenPlace();

  onTestFinished(() => {
    place.remove();
  });

  leaveGardenStorePartial(place);

  const installed = installGarden(place, manualClock(0));

  expect(installed).toStrictEqual({
    kind: 'refused',
    reason: 'partial',
    detail:
      'the store holds tables but no installation, left by an install or import that stopped part way; move the file aside and check what it holds before you run again',
  });
});

test('#start refuses a store that holds tables but no installation, and closes it', async () => {
  const place = createGardenPlace();

  onTestFinished(() => {
    place.remove();
  });

  leaveGardenStorePartial(place);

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
  [
    'returns nothing',
    () =>
      new Promise<Decision>((resolve) => {
        Reflect.apply(resolve, undefined, [null]);
      }),
    'the policy gave no decision',
  ],
  [
    'returns the word allow',
    () =>
      new Promise<Decision>((resolve) => {
        Reflect.apply(resolve, undefined, ['allow']);
      }),
    'the policy gave no decision',
  ],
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

  const history = running.history({});

  await running.stop();

  expect(result).toStrictEqual({ kind: 'failed', reason: 'nettles sting the planter' });
  expect(history.map((event) => event.kind)).toStrictEqual(['core.call-failed']);

  expect(readSealedPayload(ctx.place, history[0]?.eventID ?? '')).toStrictEqual({
    reason: 'the run failed',
  });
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
      context: {},
    },
  ]);

  expect(running.history({}).map((event) => [event.kind, event.open])).toStrictEqual([
    ['core.held', { operation: 'garden.sow', actorRole: 'assistant' }],
  ]);
});

test('#call hands each rule its client context, so one rule decides the same call apart for 2 jobs', async () => {
  const ctx = setupTest();

  const running = await ctx.startWith({
    policy: {
      ...ctx.allowAll,
      'garden.sow': (call) =>
        call.context.jobID === 'weekly-seed-order'
          ? { kind: 'allow' }
          : { kind: 'hold', reason: 'the owner picks crops' },
    },
  });

  const results = await Promise.all([
    running
      .client(ctx.assistant, ['garden.sow'], { jobID: 'weekly-seed-order' })
      .call('garden.sow', { crop: 'bean' }),
    running
      .client(ctx.assistant, ['garden.sow'], { jobID: 'spring-planting' })
      .call('garden.sow', { crop: 'bean' }),
  ]);

  expect(results).toStrictEqual([
    { kind: 'done', value: { packetID: expect.any(String) } },
    { kind: 'held', holdID: expect.any(String), reason: 'the owner picks crops' },
  ]);
});

test('#call hands each rule its client context before a prepare, so one rule decides a prepared call apart for 2 jobs', async () => {
  const ctx = setupTest();

  const running = await ctx.startWith({
    policy: {
      ...ctx.allowAll,
      'garden.sow-prepared': (call) =>
        call.context.jobID === 'weekly-seed-order'
          ? { kind: 'allow' }
          : { kind: 'hold', reason: 'the owner picks crops' },
    },
  });

  const results = await Promise.all([
    running
      .client(ctx.assistant, ['garden.sow-prepared'], { jobID: 'weekly-seed-order' })
      .call('garden.sow-prepared', { crop: 'bean' }),
    running
      .client(ctx.assistant, ['garden.sow-prepared'], { jobID: 'spring-planting' })
      .call('garden.sow-prepared', { crop: 'bean' }),
  ]);

  expect(results).toStrictEqual([
    { kind: 'done', value: { crop: 'labelled bean' } },
    { kind: 'held', holdID: expect.any(String), reason: 'the owner picks crops' },
  ]);
});

test('#call gives a rule an empty context for a client made without one', async () => {
  const ctx = setupTest();
  const seen: CallContext[] = [];

  const running = await ctx.startWith({
    policy: {
      ...ctx.allowAll,
      'garden.sow': (call) => {
        seen.push(call.context);

        return { kind: 'allow' };
      },
    },
  });

  await running.client(ctx.assistant, ['garden.sow']).call('garden.sow', { crop: 'bean' });

  expect(seen).toStrictEqual([{}]);
});

test('#holds keeps the context of the client whose call it holds', async () => {
  const ctx = setupTest();

  const running = await ctx.startWith({
    policy: { ...ctx.allowAll, 'garden.sow': () => ({ kind: 'hold', reason: 'ask' }) },
  });

  await running
    .client(ctx.assistant, ['garden.sow'], { taskID: 'task-1', jobID: 'weekly-seed-order' })
    .call('garden.sow', { crop: 'bean' });

  expect(running.holds()).toStrictEqual([
    {
      holdID: expect.any(String),
      actor: ctx.assistant,
      operation: 'garden.sow',
      input: { crop: 'bean' },
      reason: 'ask',
      atMs: ctx.clock.now(),
      context: { taskID: 'task-1', jobID: 'weekly-seed-order' },
    },
  ]);
});

test('#client refuses a context with a key core does not know', async () => {
  const ctx = setupTest();

  const running = await ctx.startWith({ policy: ctx.allowAll });

  const context = { jobID: 'weekly-seed-order', rule: 'allow' };

  expect(() => running.client(ctx.assistant, ['garden.sow'], context)).toThrowWithMessage(
    Error,
    /takes taskID and jobID, not rule/u,
  );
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
    ['events.erased', ctx.owner.actorID],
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
    ['events.erased', { count: 1, target: 'event' }],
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
    ['events.erased', { count: 1, target: 'event' }],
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
      ...store,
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
      ...store,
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
        ...store,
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

test('#settle answers already-settled after a rebuild, even when the settlement payload was erased', async () => {
  const ctx = setupTest();

  const running = await ctx.startWith({
    policy: { ...ctx.allowAll, 'garden.sow': () => ({ kind: 'hold', reason: 'check the crop' }) },
  });

  const held = await running.client(ctx.owner, ['garden.sow']).call('garden.sow', { crop: 'bean' });

  const holdID = held.kind === 'held' ? held.holdID : '';

  await running.settle(ctx.owner, holdID, 'approve');

  const settledID =
    running
      .history({ subject: { type: 'hold', id: holdID } })
      .find((event) => event.kind === 'core.settled')?.eventID ?? '';

  await running.client(ctx.owner, ['garden.erase']).call('garden.erase', { eventID: settledID });
  await running.stop();

  staleGardenProjections(ctx.place);

  const rebuilt = await ctx.startWith({ policy: ctx.allowAll });
  const second = await rebuilt.settle(ctx.owner, holdID, 'approve');
  const count = await rebuilt.client(ctx.owner, ['garden.count']).call('garden.count', {});

  expect({ second, count }).toStrictEqual({
    second: { kind: 'already-settled', verdict: 'approve' },
    count: { kind: 'done', value: 1 },
  });
});

test('#settle erases the held input and removes the hold reason once the hold settles', async () => {
  const ctx = setupTest();

  const running = await ctx.startWith({
    policy: {
      ...ctx.allowAll,
      'garden.sow': () => ({ kind: 'hold', reason: 'check the crop tansy-4be2' }),
    },
  });

  const held = await running.client(ctx.owner, ['garden.sow']).call('garden.sow', { crop: 'bean' });

  const holdID = held.kind === 'held' ? held.holdID : '';

  await running.settle(ctx.owner, holdID, 'reject');

  const heldEvent = running
    .history({ subject: { type: 'hold', id: holdID } })
    .find((event) => event.kind === 'core.held');

  expect({
    payload: heldEvent?.payload.kind,
    open: heldEvent?.open,
    reasonOnDisk: readGardenFiles(ctx.place).includes('tansy-4be2'),
  }).toStrictEqual({
    payload: 'erased',
    open: { operation: 'garden.sow', actorRole: 'owner' },
    reasonOnDisk: false,
  });
});

test('#stop refuses a write from a worker pass that outlived the stop timeout', async () => {
  const ctx = setupTest();
  const gate = Promise.withResolvers<undefined>();
  const write = Promise.withResolvers<unknown>();

  const weeder: Worker = {
    name: 'weeder',
    everyMs: 60_000,
    run: async (work) => {
      await gate.promise;

      write.resolve(
        new Promise((resolve) => {
          resolve(work.transaction((tx) => tx.erase({ subject: { type: 'packet', id: 'any' } })));
        }),
      );
    },
  };

  const running = await ctx.startWith({
    policy: ctx.allowAll,
    options: { weeder },
    stopTimeoutMs: 10,
  });

  await running.stop();

  gate.resolve(undefined);

  expect(write.promise).rejects.toThrow(
    'the host stopped, so a pass that outlived the stop timeout cannot write',
  );
});

test('#start refuses an active store whose owner actors are gone, and closes it', async () => {
  const ctx = setupTest();

  loseGardenOwners(ctx.place);

  const started = await ctx.startRaw({ policy: ctx.allowAll });

  expect(started).toStrictEqual({
    kind: 'failed',
    step: 'check',
    error: 'no-owner: the installation has no owner actor; restore the actors from a backup',
    closed: ['store'],
  });
});

test('#call runs the operation with the same parsed input the policy judged', async () => {
  const ctx = setupTest();
  const judged: string[] = [];

  const running = await ctx.startWith({
    policy: {
      ...ctx.allowAll,
      'garden.stamp': (call) => {
        judged.push(call.input.stamp);

        return { kind: 'allow' };
      },
    },
  });

  const stamped = await running
    .client(ctx.owner, ['garden.stamp'])
    .call('garden.stamp', { stamp: 'the caller sent this' });

  expect({ stamped, judged }).toStrictEqual({
    stamped: { kind: 'done', value: String(judged[0]) },
    judged: [expect.any(String)],
  });
});

test('#call denies a call whose synchronous rule returned after the policy timeout', async () => {
  const ctx = setupTest();

  const running = await ctx.startWith({
    policyTimeoutMs: 5,
    policy: {
      ...ctx.allowAll,
      'garden.count': () => {
        const untilMs = performance.now() + 30;

        while (performance.now() < untilMs) {
          // A rule that blocks the thread past its deadline.
        }

        return { kind: 'allow' };
      },
    },
  });

  const counted = await running.client(ctx.owner, ['garden.count']).call('garden.count', {});

  expect(counted).toStrictEqual({ kind: 'denied', reason: 'the policy took longer than 5 ms' });
});

test('#start returns failed when the build throws a value with no prototype', async () => {
  // oxlint-disable-next-line typescript/prefer-promise-reject-errors -- the case is a non-Error reason
  const started = await start(() => Promise.reject(Object.create(null)));

  expect(started).toStrictEqual({
    kind: 'failed',
    step: 'build',
    error: 'a thrown value that could not be described',
    closed: [],
  });
});

test('#install names the cause when a projection cannot sync', () => {
  const place = createGardenPlace();

  onTestFinished(() => {
    place.remove();
  });

  const installed = installGarden(place, manualClock(0), [garden({ failsReset: true })]);

  expect(installed).toStrictEqual({
    kind: 'refused',
    reason: 'migrate',
    detail: 'failed: garden/packets: the packets projection could not reset',
  });
});

test('#install succeeds on a store where an earlier install failed after migrating', () => {
  const place = createGardenPlace();

  onTestFinished(() => {
    place.remove();
  });

  installGarden(place, manualClock(0), [garden({ failsReset: true })]);

  const installed = installGarden(place, manualClock(0));

  expect(installed).toStrictEqual({
    kind: 'installed',
    installationID: expect.any(String),
    actors: [
      { actorID: expect.any(String), role: 'owner' },
      { actorID: expect.any(String), role: 'assistant' },
    ],
  });
});

test('#call fails an erase that a projection left out of the plan would miss, until the plan installs it again', async () => {
  const ctx = setupTest();

  const first = await ctx.startWith({ policy: ctx.allowAll });
  const sown = await first.client(ctx.owner, ['garden.sow']).call('garden.sow', { crop: 'bean' });

  const packetID = sown.kind === 'done' ? sown.value.packetID : '';

  await first.stop();

  const without = await ctx.startWith({
    policy: ctx.allowAll,
    options: { leavesOutPackets: true },
  });

  const refused = await without
    .client(ctx.owner, ['garden.erase'])
    .call('garden.erase', { type: 'packet', id: packetID });

  await without.stop();

  const restored = await ctx.startWith({ policy: ctx.allowAll });

  const erased = await restored
    .client(ctx.owner, ['garden.erase'])
    .call('garden.erase', { type: 'packet', id: packetID });

  expect({ refused, erased }).toStrictEqual({
    refused: {
      kind: 'failed',
      reason:
        'cannot erase: projection garden/packets read garden.sown events and is not installed, so a copy may stay in its rows; install it, sync, and erase again',
    },
    erased: { kind: 'done', value: [expect.any(String)] },
  });
});

test('#settle leaves the same hold rows live as a rebuild makes, after the settlement event is erased', async () => {
  const ctx = setupTest();

  const running = await ctx.startWith({
    policy: { ...ctx.allowAll, 'garden.sow': () => ({ kind: 'hold', reason: 'check the crop' }) },
  });

  const settled = await running
    .client(ctx.owner, ['garden.sow'])
    .call('garden.sow', { crop: 'bean' });

  const pending = await running
    .client(ctx.owner, ['garden.sow'])
    .call('garden.sow', { crop: 'leek' });

  const settledID = settled.kind === 'held' ? settled.holdID : '';

  await running.settle(ctx.owner, settledID, 'approve');

  const settlementEventID =
    running
      .history({ subject: { type: 'hold', id: settledID } })
      .find((event) => event.kind === 'core.settled')?.eventID ?? '';

  await running
    .client(ctx.owner, ['garden.erase'])
    .call('garden.erase', { eventID: settlementEventID });

  await running.stop();

  const live = readHoldTables(ctx.place);

  staleGardenProjections(ctx.place);

  const rebuilt = await ctx.startWith({ policy: ctx.allowAll });

  await rebuilt.stop();

  const afterRebuild = readHoldTables(ctx.place);

  expect({ pendingKind: pending.kind, afterRebuild }).toStrictEqual({
    pendingKind: 'held',
    afterRebuild: live,
  });
});

test('#holds reads a hold reason and input back while neither is in the files on disk', async () => {
  const ctx = setupTest();

  const running = await ctx.startWith({
    policy: {
      ...ctx.allowAll,
      'garden.sow': () => ({ kind: 'hold', reason: 'ask about borage-c81f' }),
    },
  });

  await running.client(ctx.owner, ['garden.sow']).call('garden.sow', { crop: 'yarrow-5d3a' });

  const holds = running.holds();
  const files = readGardenFiles(ctx.place);

  expect({
    holds: holds.map((hold) => [hold.input, hold.reason]),
    onDisk: [files.includes('yarrow-5d3a'), files.includes('borage-c81f')],
  }).toStrictEqual({
    holds: [[{ crop: 'yarrow-5d3a' }, 'ask about borage-c81f']],
    onDisk: [false, false],
  });
});

test('#readPayload opens a present payload, and reports an erased one', async () => {
  const ctx = setupTest();

  const running = await ctx.startWith({ policy: ctx.allowAll });
  const sown = await running.client(ctx.owner, ['garden.sow']).call('garden.sow', { crop: 'bean' });

  const packetID = sown.kind === 'done' ? sown.value.packetID : '';
  const eventID = running.history({ subject: { type: 'packet', id: packetID } })[0]?.eventID ?? '';
  const reader = running.client(ctx.owner, ['garden.read-payload', 'garden.erase']);

  const present = await reader.call('garden.read-payload', { eventID });

  await reader.call('garden.erase', { eventID });

  const erased = await reader.call('garden.read-payload', { eventID });

  expect({ present, erased }).toStrictEqual({
    present: { kind: 'done', value: { kind: 'present', payload: { crop: 'bean' } } },
    erased: { kind: 'done', value: { kind: 'erased' } },
  });
});

test('#readPayload reports a damaged payload as a value naming the event', async () => {
  const ctx = setupTest();

  const first = await ctx.startWith({ policy: ctx.allowAll });
  const sown = await first.client(ctx.owner, ['garden.sow']).call('garden.sow', { crop: 'bean' });

  const packetID = sown.kind === 'done' ? sown.value.packetID : '';
  const eventID = first.history({ subject: { type: 'packet', id: packetID } })[0]?.eventID ?? '';

  await first.stop();

  damageGardenPayload(ctx.place, eventID);

  const running = await ctx.startWith({ policy: ctx.allowAll });

  const opened = await running
    .client(ctx.owner, ['garden.read-payload'])
    .call('garden.read-payload', { eventID });

  expect(opened).toStrictEqual({
    kind: 'done',
    value: { kind: 'damaged', detail: expect.stringContaining(eventID) },
  });
});

test.each([
  ['core', 'core'],
  ['an unknown ID', 'unknown'],
])('#readPayload refuses an event of %s', async (_name, which) => {
  const ctx = setupTest();

  const running = await ctx.startWith({
    policy: { ...ctx.allowAll, 'garden.sow': () => ({ kind: 'hold', reason: 'check' }) },
  });

  const held = await running.client(ctx.owner, ['garden.sow']).call('garden.sow', { crop: 'bean' });

  const holdID = held.kind === 'held' ? held.holdID : '';
  const coreEventID = running.history({ subject: { type: 'hold', id: holdID } })[0]?.eventID ?? '';
  const eventID = which === 'core' ? coreEventID : crypto.randomUUID();

  const opened = await running
    .client(ctx.owner, ['garden.read-payload'])
    .call('garden.read-payload', { eventID });

  expect(opened).toStrictEqual({
    kind: 'failed',
    reason:
      which === 'core'
        ? "open the payload of an installed feature's event, not a core.held event"
        : `open the payload of an event in the log, not ${eventID}`,
  });
});

test('#fingerprint gives repeated text one hex fingerprint and every other text its own', async () => {
  const ctx = setupTest();

  const running = await ctx.startWith({ policy: ctx.allowAll });

  const result = await running
    .client(ctx.owner, ['garden.fingerprint'])
    .call('garden.fingerprint', { texts: ['yarrow', 'yarrow', 'borage', '\uD800', '\uD801'] });

  const fingerprints = result.kind === 'done' ? result.value : [];

  expect({
    repeatMatches: fingerprints[0] === fingerprints[1],
    distinct: new Set(fingerprints).size,
    fingerprints,
  }).toStrictEqual({
    repeatMatches: true,
    distinct: 4,
    fingerprints: Array.from({ length: 5 }, () => expect.stringMatching(/^[0-9a-f]{64}$/v)),
  });
});

test('#fingerprint gives the same text the same fingerprint after a restart', async () => {
  const ctx = setupTest();

  const first = await ctx.startWith({ policy: ctx.allowAll });

  const before = await first
    .client(ctx.owner, ['garden.fingerprint'])
    .call('garden.fingerprint', { texts: ['yarrow'] });

  await first.stop();

  const running = await ctx.startWith({ policy: ctx.allowAll });

  const after = await running
    .client(ctx.owner, ['garden.fingerprint'])
    .call('garden.fingerprint', { texts: ['yarrow'] });

  expect(after).toStrictEqual(before);
});

test('#readPayload reads an event as present again after a scope that erased it rolls back', async () => {
  const ctx = setupTest();

  const running = await ctx.startWith({ policy: ctx.allowAll });
  const sown = await running.client(ctx.owner, ['garden.sow']).call('garden.sow', { crop: 'bean' });

  const packetID = sown.kind === 'done' ? sown.value.packetID : '';
  const eventID = running.history({ subject: { type: 'packet', id: packetID } })[0]?.eventID ?? '';

  const opened = await running
    .client(ctx.owner, ['garden.erase-in-attempt'])
    .call('garden.erase-in-attempt', { eventID });

  expect(opened).toStrictEqual({
    kind: 'done',
    value: { kind: 'present', payload: { crop: 'bean' } },
  });
});

test('#readPayload refuses an event whose append a scope rolled back after reading it', async () => {
  const ctx = setupTest();

  const running = await ctx.startWith({ policy: ctx.allowAll });

  const opened = await running
    .client(ctx.owner, ['garden.sow-in-attempt'])
    .call('garden.sow-in-attempt', { crop: 'bean' });

  expect(opened).toStrictEqual({
    kind: 'failed',
    reason: expect.stringMatching(/^open the payload of an event in the log, not /v),
  });
});

test('#holds lists a hold whose held event is missing as damaged', async () => {
  const ctx = setupTest();

  const first = await ctx.startWith({
    policy: { ...ctx.allowAll, 'garden.sow': () => ({ kind: 'hold', reason: 'check' }) },
  });

  const held = await first.client(ctx.owner, ['garden.sow']).call('garden.sow', { crop: 'bean' });

  const holdID = held.kind === 'held' ? held.holdID : '';
  const heldEventID = first.history({ subject: { type: 'hold', id: holdID } })[0]?.eventID ?? '';

  await first.stop();

  dropGardenEvent(ctx.place, heldEventID);

  const running = await ctx.startWith({ policy: ctx.allowAll });

  const holds = running.holds();

  expect(holds).toStrictEqual([
    {
      holdID,
      actor: ctx.owner,
      operation: 'garden.sow',
      input: null,
      reason: `the held payload could not be opened: the core.held event ${heldEventID} is missing from the log`,
      atMs: ctx.clock.now(),
      context: {},
    },
  ]);
});

test('#settle returns the error of a failed run to the settler and seals only the outcome', async () => {
  const ctx = setupTest();

  const running = await ctx.startWith({
    policy: { ...ctx.allowAll, 'garden.sow': () => ({ kind: 'hold', reason: 'check' }) },
  });

  const held = await running
    .client(ctx.owner, ['garden.sow'])
    .call('garden.sow', { crop: 'thistle-7b2e' });

  const holdID = held.kind === 'held' ? held.holdID : '';

  const settlement = await running.settle(ctx.owner, holdID, 'approve');

  const settled =
    running
      .history({ subject: { type: 'hold', id: holdID } })
      .find((event) => event.kind === 'core.settled')?.eventID ?? '';

  await running.stop();

  expect({ settlement, sealed: readSealedPayload(ctx.place, settled) }).toStrictEqual({
    settlement: { kind: 'failed', reason: 'the planter dropped thistle-7b2e' },
    sealed: {},
  });
});

test('#stageImport refuses a hold whose held event is erased', () => {
  const place = createGardenPlace();

  onTestFinished(() => {
    place.remove();
  });

  const stagedImport = stageGardenImport(place);

  onTestFinished(() => {
    stagedImport.store.close();
  });

  const staged = stagedImport.staged;
  const holdID = crypto.randomUUID();
  const heldEventID = crypto.randomUUID();

  staged.transaction((sql, log) => {
    log.append(sql, {
      eventID: heldEventID,
      actorID: 'actor-3f1c',
      atMs: 1,
      kind: 'core.held',
      subject: { type: 'hold', id: holdID },
      open: { operation: 'garden.sow', actorRole: 'owner' },
      payload: { input: { crop: 'bean' }, reason: 'check' },
    });

    log.erase(sql, { eventID: heldEventID }, { actorID: 'actor-3f1c', atMs: 2 });
  });

  expect(() => {
    staged.transaction((sql) => {
      staged.hold(sql, {
        holdID,
        heldEventID,
        actor: { actorID: 'actor-3f1c', role: 'owner' },
        operation: 'garden.sow',
        atMs: 1,
      });
    });
  }).toThrowWithMessage(
    Error,
    `import hold ${holdID} with its held input, not the erased event ${heldEventID}`,
  );
});

test('#install reports the refusal of a racing installer, not a failed commit', () => {
  const place = createGardenPlace();

  onTestFinished(() => {
    place.remove();
  });

  const installed = installGardenAgainstRacer(place, manualClock(Date.UTC(2026, 11, 16, 9)));

  expect(installed).toStrictEqual({
    kind: 'refused',
    reason: 'already-installed',
    detail: 'installation the-racing-installation exists',
  });
});

test('#call hands the run what prepare made, after the policy judged the input as sent', async () => {
  const ctx = setupTest();
  const policed: string[] = [];
  const gate = createPrepareGate();

  const running = await ctx.startWith({
    policy: {
      ...ctx.allowAll,
      'garden.sow-prepared': (call) => {
        policed.push(call.input.crop);

        return { kind: 'allow' };
      },
    },
    options: { preparer: gate.preparer },
  });

  const call = running
    .client(ctx.assistant, ['garden.sow-prepared'])
    .call('garden.sow-prepared', { crop: 'leek' });

  await waitFor(() => {
    expect(gate.waiting).toHaveLength(1);
  });

  gate.waiting[0]?.resolve('leek seedlings');

  const result = await call;

  expect(result).toStrictEqual({ kind: 'done', value: { crop: 'leek seedlings' } });
  expect(policed).toStrictEqual(['leek']);
  expect(gate.crops).toStrictEqual(['leek']);
});

test('#call lets prepare read the store as the caller, with its client context', async () => {
  const ctx = setupTest();

  const running = await ctx.startWith({ policy: ctx.allowAll });
  const packetID = await sowGardenPacket(running, ctx.owner, 'kale');

  const result = await running
    .client(ctx.assistant, ['garden.copy-prepared'], { taskID: 'weekly-harvest' })
    .call('garden.copy-prepared', { packetID });

  expect(result).toStrictEqual({
    kind: 'done',
    value: { crop: 'kale', readBy: ctx.assistant.actorID, context: { taskID: 'weekly-harvest' } },
  });
});

test('#call answers failed when a prepare read returns a promise', async () => {
  const ctx = setupTest();

  const running = await ctx.startWith({
    policy: ctx.allowAll,
    options: {
      copier: (scope) => {
        void scope.read(() => Promise.resolve('later'));

        return Promise.resolve();
      },
    },
  });

  const result = await running
    .client(ctx.assistant, ['garden.copy-prepared'])
    .call('garden.copy-prepared', { packetID: 'any-packet' });

  expect(result).toStrictEqual({
    kind: 'failed',
    reason: 'the preparation failed: run synchronously: return a value, not a promise',
  });
});

test('#call refuses a read through a prepare scope once its prepare has ended', async () => {
  const ctx = setupTest();
  const kept: PrepareScope[] = [];

  const running = await ctx.startWith({
    policy: ctx.allowAll,
    options: {
      copier: (scope) => {
        kept.push(scope);

        return Promise.resolve();
      },
    },
  });

  await running
    .client(ctx.assistant, ['garden.copy-prepared'])
    .call('garden.copy-prepared', { packetID: 'any-packet' });

  expect(() => kept[0]?.read(() => 'late')).toThrow('read the store only while prepare runs');
});

test('#call lets a feature read an attachment of its own event', async () => {
  const ctx = setupTest();

  const running = await ctx.startWith({ policy: ctx.allowAll });

  const gardener = running.client(ctx.owner, ['garden.sow-with-photo', 'garden.read-photo']);

  const sown = await gardener.call('garden.sow-with-photo', { crop: 'fennel' });
  const read = await gardener.call('garden.read-photo', requireDone(sown));

  expect(read).toStrictEqual({ kind: 'done', value: { kind: 'present', text: 'photo of fennel' } });
});

test('#call reads an attachment of an erased event as erased', async () => {
  const ctx = setupTest();

  const running = await ctx.startWith({ policy: ctx.allowAll });

  const gardener = running.client(ctx.owner, [
    'garden.sow-with-photo',
    'garden.read-photo',
    'garden.erase',
  ]);

  const photoSown = await gardener.call('garden.sow-with-photo', { crop: 'fennel' });

  const photo = requireDone(photoSown);

  await gardener.call('garden.erase', { eventID: photo.eventID });

  const read = await gardener.call('garden.read-photo', photo);

  expect(read).toStrictEqual({ kind: 'done', value: { kind: 'erased' } });
});

test('#call fails a read of an attachment that belongs to another event', async () => {
  const ctx = setupTest();

  const running = await ctx.startWith({ policy: ctx.allowAll });

  const gardener = running.client(ctx.owner, ['garden.sow-with-photo', 'garden.read-photo']);

  const fennelSown = await gardener.call('garden.sow-with-photo', { crop: 'fennel' });

  const fennel = requireDone(fennelSown);

  const dillSown = await gardener.call('garden.sow-with-photo', { crop: 'dill' });

  const dill = requireDone(dillSown);

  const read = await gardener.call('garden.read-photo', {
    eventID: fennel.eventID,
    attachmentID: dill.attachmentID,
  });

  expect(read).toMatchObject({ kind: 'failed' });
});

test("#call fails a feature's read of an attachment of core's own event", async () => {
  const ctx = setupTest();

  const running = await ctx.startWith({
    policy: { ...ctx.allowAll, 'garden.sow': () => ({ kind: 'hold', reason: 'ask first' }) },
  });

  await running.client(ctx.assistant, ['garden.sow']).call('garden.sow', { crop: 'fennel' });

  const held = running.history({}).find((event) => event.kind === 'core.held');

  const read = await running
    .client(ctx.owner, ['garden.read-photo'])
    .call('garden.read-photo', { eventID: held?.eventID ?? 'none', attachmentID: 'none' });

  expect(read).toMatchObject({
    kind: 'failed',
    reason: expect.stringContaining("this feature's own event"),
  });
});

test('#call never prepares a call the policy denies', async () => {
  const ctx = setupTest();
  const gate = createPrepareGate();

  const running = await ctx.startWith({
    policy: {
      ...ctx.allowAll,
      'garden.sow-prepared': () => ({ kind: 'deny', reason: 'no leeks' }),
    },
    options: { preparer: gate.preparer },
  });

  const result = await running
    .client(ctx.assistant, ['garden.sow-prepared'])
    .call('garden.sow-prepared', { crop: 'leek' });

  expect(result).toStrictEqual({ kind: 'denied', reason: 'no leeks' });
  expect(gate.crops).toStrictEqual([]);
});

test('#call answers failed and writes only the failure record when prepare rejects', async () => {
  const ctx = setupTest();

  const running = await ctx.startWith({
    policy: ctx.allowAll,
    options: { preparer: () => Promise.reject(new Error('the seed tray cracked')) },
  });

  const result = await running
    .client(ctx.assistant, ['garden.sow-prepared'])
    .call('garden.sow-prepared', { crop: 'leek' });

  const history = running.history({});

  await running.stop();

  expect(result).toStrictEqual({
    kind: 'failed',
    reason: 'the preparation failed: the seed tray cracked',
  });

  expect(history.map((event) => event.kind)).toStrictEqual(['core.call-failed']);

  expect(readSealedPayload(ctx.place, history[0]?.eventID ?? '')).toStrictEqual({
    reason: 'the preparation failed',
  });
});

test('#call answers stopped and writes nothing when the host stops during prepare', async () => {
  const ctx = setupTest();
  const gate = createPrepareGate();

  const running = await ctx.startWith({
    policy: ctx.allowAll,
    options: { preparer: gate.preparer },
  });

  const call = running
    .client(ctx.assistant, ['garden.sow-prepared'])
    .call('garden.sow-prepared', { crop: 'leek' });

  await waitFor(() => {
    expect(gate.waiting).toHaveLength(1);
  });

  const shutdown = await running.stop();
  const result = await call;

  gate.waiting[0]?.resolve('leek seedlings');

  const restarted = await ctx.startWith({ policy: ctx.allowAll });

  expect(result).toStrictEqual({ kind: 'stopped' });
  expect(shutdown.errors).toStrictEqual([]);
  expect(restarted.history({})).toStrictEqual([]);
});

test('#settle answers not-owner to an approval by anyone but the owner, and never prepares the hold', async () => {
  const ctx = setupTest();
  const gate = createPrepareGate();

  const running = await ctx.startWith({
    policy: { ...ctx.allowAll, 'garden.sow-prepared': () => ({ kind: 'hold', reason: 'ask' }) },
    options: { preparer: gate.preparer },
  });

  const held = await running
    .client(ctx.assistant, ['garden.sow-prepared'])
    .call('garden.sow-prepared', { crop: 'secret leek' });

  const holdID = held.kind === 'held' ? held.holdID : '';

  const settled = await running.settle(ctx.assistant, holdID, 'approve');

  expect(settled).toStrictEqual({ kind: 'not-owner' });
  expect(gate.crops).toStrictEqual([]);
  expect(running.holds().map((hold) => hold.holdID)).toStrictEqual([holdID]);
});

test('#settle answers already-settled to an approval of a settled hold, and never prepares it again', async () => {
  const ctx = setupTest();
  const gate = createPrepareGate();

  const running = await ctx.startWith({
    policy: { ...ctx.allowAll, 'garden.sow-prepared': () => ({ kind: 'hold', reason: 'ask' }) },
    options: { preparer: gate.preparer },
  });

  const held = await running
    .client(ctx.assistant, ['garden.sow-prepared'])
    .call('garden.sow-prepared', { crop: 'leek' });

  const holdID = held.kind === 'held' ? held.holdID : '';

  const rejected = await running.settle(ctx.owner, holdID, 'reject');
  const approved = await running.settle(ctx.owner, holdID, 'approve');

  expect({ rejected, approved }).toStrictEqual({
    rejected: { kind: 'rejected' },
    approved: { kind: 'already-settled', verdict: 'reject' },
  });

  expect(gate.crops).toStrictEqual([]);
});

test('#settle prepares an approved hold from its held input and runs it once', async () => {
  const ctx = setupTest();
  const gate = createPrepareGate();

  const running = await ctx.startWith({
    policy: { ...ctx.allowAll, 'garden.sow-prepared': () => ({ kind: 'hold', reason: 'ask' }) },
    options: { preparer: gate.preparer },
  });

  const held = await running
    .client(ctx.assistant, ['garden.sow-prepared'])
    .call('garden.sow-prepared', { crop: 'leek' });

  const holdID = held.kind === 'held' ? held.holdID : '';
  const cropsBeforeApproval = [...gate.crops];
  const settlement = running.settle(ctx.owner, holdID, 'approve');

  await waitFor(() => {
    expect(gate.waiting).toHaveLength(1);
  });

  gate.waiting[0]?.resolve('leek seedlings');

  const settled = await settlement;

  expect(cropsBeforeApproval).toStrictEqual([]);
  expect(settled).toStrictEqual({ kind: 'done', value: { crop: 'leek seedlings' } });
  expect(running.holds()).toStrictEqual([]);
});

test('#settle prepares an approved hold as the actor that made it, with its client context', async () => {
  const ctx = setupTest();

  const running = await ctx.startWith({
    policy: {
      ...ctx.allowAll,
      'garden.copy-prepared': () => ({ kind: 'hold', reason: 'the owner checks each copy' }),
    },
  });

  const packetID = await sowGardenPacket(running, ctx.owner, 'chard');

  const held = await running
    .client(ctx.assistant, ['garden.copy-prepared'], { jobID: 'seed-swap' })
    .call('garden.copy-prepared', { packetID });

  const settled = await running.settle(ctx.owner, requireHoldID(held), 'approve');

  expect(settled).toStrictEqual({
    kind: 'done',
    value: { crop: 'chard', readBy: ctx.assistant.actorID, context: { jobID: 'seed-swap' } },
  });
});

test('#settle lets one of two approvals that both prepared run the hold', async () => {
  const ctx = setupTest();
  const gate = createPrepareGate();

  const running = await ctx.startWith({
    policy: { ...ctx.allowAll, 'garden.sow-prepared': () => ({ kind: 'hold', reason: 'ask' }) },
    options: { preparer: gate.preparer },
  });

  const held = await running
    .client(ctx.assistant, ['garden.sow-prepared'])
    .call('garden.sow-prepared', { crop: 'leek' });

  const holdID = held.kind === 'held' ? held.holdID : '';
  const first = running.settle(ctx.owner, holdID, 'approve');
  const second = running.settle(ctx.owner, holdID, 'approve');

  await waitFor(() => {
    expect(gate.waiting).toHaveLength(2);
  });

  gate.waiting[1]?.resolve('second seedlings');
  gate.waiting[0]?.resolve('first seedlings');

  const settlements = await Promise.all([first, second]);
  const count = await running.client(ctx.owner, ['garden.count']).call('garden.count', {});

  expect(settlements).toStrictEqual([
    { kind: 'already-settled', verdict: 'approve' },
    { kind: 'done', value: { crop: 'second seedlings' } },
  ]);

  expect(count).toStrictEqual({ kind: 'done', value: 1 });
});

test('#settle lets a rejection that lands while an approval prepares win, and never runs the hold', async () => {
  const ctx = setupTest();
  const gate = createPrepareGate();

  const running = await ctx.startWith({
    policy: { ...ctx.allowAll, 'garden.sow-prepared': () => ({ kind: 'hold', reason: 'ask' }) },
    options: { preparer: gate.preparer },
  });

  const held = await running
    .client(ctx.assistant, ['garden.sow-prepared'])
    .call('garden.sow-prepared', { crop: 'leek' });

  const holdID = held.kind === 'held' ? held.holdID : '';
  const approval = running.settle(ctx.owner, holdID, 'approve');

  await waitFor(() => {
    expect(gate.waiting).toHaveLength(1);
  });

  const rejection = await running.settle(ctx.owner, holdID, 'reject');

  gate.waiting[0]?.resolve('leek seedlings');

  const approved = await approval;
  const count = await running.client(ctx.owner, ['garden.count']).call('garden.count', {});

  expect(rejection).toStrictEqual({ kind: 'rejected' });
  expect(approved).toStrictEqual({ kind: 'already-settled', verdict: 'reject' });
  expect(count).toStrictEqual({ kind: 'done', value: 0 });
});

test('#settle answers failed and keeps the hold open when prepare rejects, so a later approval runs it', async () => {
  const ctx = setupTest();
  const gate = createPrepareGate();

  const running = await ctx.startWith({
    policy: { ...ctx.allowAll, 'garden.sow-prepared': () => ({ kind: 'hold', reason: 'ask' }) },
    options: { preparer: gate.preparer },
  });

  const held = await running
    .client(ctx.assistant, ['garden.sow-prepared'])
    .call('garden.sow-prepared', { crop: 'leek' });

  const holdID = held.kind === 'held' ? held.holdID : '';
  const firstApproval = running.settle(ctx.owner, holdID, 'approve');

  await waitFor(() => {
    expect(gate.waiting).toHaveLength(1);
  });

  gate.waiting[0]?.reject(new Error('the seed tray cracked'));

  const failed = await firstApproval;

  const openHolds = running.holds().map((hold) => hold.holdID);
  const secondApproval = running.settle(ctx.owner, holdID, 'approve');

  await waitFor(() => {
    expect(gate.waiting).toHaveLength(2);
  });

  gate.waiting[1]?.resolve('leek seedlings');

  const done = await secondApproval;

  expect(failed).toStrictEqual({
    kind: 'failed',
    reason: 'the preparation failed: the seed tray cracked',
  });

  expect(openHolds).toStrictEqual([holdID]);
  expect(done).toStrictEqual({ kind: 'done', value: { crop: 'leek seedlings' } });
});

test('#settle answers stopped and keeps the hold when the host stops during its prepare', async () => {
  const ctx = setupTest();
  const gate = createPrepareGate();

  const policy: Policy<GardenOperations> = {
    ...ctx.allowAll,
    'garden.sow-prepared': () => ({ kind: 'hold', reason: 'ask' }),
  };

  const running = await ctx.startWith({ policy, options: { preparer: gate.preparer } });

  const held = await running
    .client(ctx.assistant, ['garden.sow-prepared'])
    .call('garden.sow-prepared', { crop: 'leek' });

  const holdID = held.kind === 'held' ? held.holdID : '';
  const approval = running.settle(ctx.owner, holdID, 'approve');

  await waitFor(() => {
    expect(gate.waiting).toHaveLength(1);
  });

  await running.stop();

  const stopped = await approval;
  const restarted = await ctx.startWith({ policy });

  expect(stopped).toStrictEqual({ kind: 'stopped' });
  expect(restarted.holds().map((hold) => hold.holdID)).toStrictEqual([holdID]);
});

test('#settle refuses an approved hold that the policy now denies, and never runs it', async () => {
  const ctx = setupTest();
  const rules = { sow: 'hold' };

  const running = await ctx.startWith({
    policy: {
      ...ctx.allowAll,
      'garden.sow': () =>
        rules.sow === 'hold'
          ? { kind: 'hold', reason: 'ask first' }
          : { kind: 'deny', reason: 'no beans this year' },
    },
  });

  const held = await running
    .client(ctx.assistant, ['garden.sow'])
    .call('garden.sow', { crop: 'bean' });

  rules.sow = 'deny';

  const settlement = await running.settle(ctx.owner, requireHoldID(held), 'approve');

  expect(settlement).toStrictEqual({ kind: 'denied', reason: 'no beans this year' });
});

test('#settle leaves no packet and no open hold after a denied approval', async () => {
  const ctx = setupTest();
  const rules = { sow: 'hold' };

  const running = await ctx.startWith({
    policy: {
      ...ctx.allowAll,
      'garden.sow': () =>
        rules.sow === 'hold'
          ? { kind: 'hold', reason: 'ask first' }
          : { kind: 'deny', reason: 'no beans this year' },
    },
  });

  const held = await running
    .client(ctx.assistant, ['garden.sow'])
    .call('garden.sow', { crop: 'bean' });

  rules.sow = 'deny';

  await running.settle(ctx.owner, requireHoldID(held), 'approve');

  expect({
    holds: running.holds(),
    events: running.history({}).map((event) => [event.kind, event.open?.['outcome']]),
  }).toStrictEqual({
    holds: [],
    events: [
      ['core.held', undefined],
      ['core.settled', 'denied'],
      ['events.erased', undefined],
    ],
  });
});

test('#settle asks the policy again with the context the held call was made in', async () => {
  const ctx = setupTest();
  const asked: CallContext[] = [];

  const running = await ctx.startWith({
    policy: {
      ...ctx.allowAll,
      'garden.sow': (call) => {
        asked.push(call.context);

        return asked.length === 1 ? { kind: 'hold', reason: 'ask first' } : { kind: 'allow' };
      },
    },
  });

  const held = await running
    .client(ctx.assistant, ['garden.sow'], { taskID: 'task-plum' })
    .call('garden.sow', { crop: 'plum' });

  await running.settle(ctx.owner, requireHoldID(held), 'approve');

  expect(asked).toStrictEqual([{ taskID: 'task-plum' }, { taskID: 'task-plum' }]);
});

test('#settle runs an approved hold the policy now allows', async () => {
  const ctx = setupTest();
  const rules = { sow: 'hold' };

  const running = await ctx.startWith({
    policy: {
      ...ctx.allowAll,
      'garden.sow': () =>
        rules.sow === 'hold' ? { kind: 'hold', reason: 'ask first' } : { kind: 'allow' },
    },
  });

  const held = await running
    .client(ctx.assistant, ['garden.sow'])
    .call('garden.sow', { crop: 'kale' });

  rules.sow = 'allow';

  const settlement = await running.settle(ctx.owner, requireHoldID(held), 'approve');

  expect(settlement).toStrictEqual({ kind: 'done', value: { packetID: expect.any(String) } });
});

test('#settle does not ask the policy again for a rejection', async () => {
  const ctx = setupTest();
  const asked: string[] = [];

  const running = await ctx.startWith({
    policy: {
      ...ctx.allowAll,
      'garden.sow': (call) => {
        asked.push(call.operation);

        return { kind: 'hold', reason: 'ask first' };
      },
    },
  });

  const held = await running
    .client(ctx.assistant, ['garden.sow'])
    .call('garden.sow', { crop: 'leek' });

  await running.settle(ctx.owner, requireHoldID(held), 'reject');

  expect(asked).toStrictEqual(['garden.sow']);
});

test('#withdrawHolds withdraws only the pending holds made in the scope it names', async () => {
  const ctx = setupTest();

  const running = await ctx.startWith({
    policy: { ...ctx.allowAll, 'garden.sow': () => ({ kind: 'hold', reason: 'ask first' }) },
  });

  await running
    .client(ctx.assistant, ['garden.sow'], { taskID: 'task-plum', jobID: 'job-orchard' })
    .call('garden.sow', { crop: 'plum' });

  ctx.clock.advance(1);

  await running
    .client(ctx.assistant, ['garden.sow'], { taskID: 'task-pear' })
    .call('garden.sow', { crop: 'pear' });

  ctx.clock.advance(1);

  await running.client(ctx.assistant, ['garden.sow']).call('garden.sow', { crop: 'fig' });

  const withdrawn = await running
    .client(ctx.owner, ['garden.withdraw'])
    .call('garden.withdraw', { taskID: 'task-plum' });

  expect({
    withdrawn,
    left: running.holds().map((hold) => hold.context),
  }).toStrictEqual({
    withdrawn: { kind: 'done', value: 1 },
    left: [{ taskID: 'task-pear' }, {}],
  });
});

test('#withdrawHolds leaves a withdrawn hold for the owner to find as not found', async () => {
  const ctx = setupTest();

  const running = await ctx.startWith({
    policy: { ...ctx.allowAll, 'garden.sow': () => ({ kind: 'hold', reason: 'ask first' }) },
  });

  const held = await running
    .client(ctx.assistant, ['garden.sow'], { jobID: 'job-orchard' })
    .call('garden.sow', { crop: 'plum' });

  await running
    .client(ctx.owner, ['garden.withdraw'])
    .call('garden.withdraw', { jobID: 'job-orchard' });

  const settlement = await running.settle(ctx.owner, requireHoldID(held), 'approve');

  expect(settlement).toStrictEqual({ kind: 'not-found' });
});

test('#withdrawHolds refuses a scope that names no task and no job', async () => {
  const ctx = setupTest();

  const running = await ctx.startWith({ policy: ctx.allowAll });

  const withdrawn = await running
    .client(ctx.owner, ['garden.withdraw'])
    .call('garden.withdraw', {});

  expect(withdrawn).toStrictEqual({
    kind: 'failed',
    reason: expect.stringContaining('withdraw holds by a taskID or a jobID'),
  });
});
