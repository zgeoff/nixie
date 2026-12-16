import { expect, expectTypeOf, test } from 'bun:test';
import { z } from 'zod';
import { feature } from '../feature.ts';
import { operation } from '../operation.ts';
import type { Decision } from '../types.ts';
import { bundle } from './bundle.ts';
import { start } from './start.ts';

function setupTest(rules: Record<string, Decision>) {
  const log: string[] = [];
  const waterings = { count: 0 };
  const bed = z.object({ bed: z.string() });

  const water = operation({
    help: 'Water a bed',
    example: { bed: 'north' },
    input: bed,
    output: bed,
    run: (input) => {
      waterings.count += 1;

      return input;
    },
  });

  const garden = feature('garden', 'Water the beds', { water });
  const store = { close: () => void log.push('close store') };
  const pump = { close: () => void log.push('close pump') };

  const irrigation = bundle({
    features: [garden],
    resources: [pump],
    attach: async (app, life) => {
      app.forActor({ id: 'timer', role: 'system' }, ['garden.water']);

      await life.take(() => ({ close: () => void log.push('close timer') }));

      log.push('attach timer');
    },
  });

  const root = bundle({ features: [irrigation], resources: [store] });
  const server = start(root, { policy: (attempt) => rules[attempt.operation] ?? 'deny' });

  return { log, waterings, server, garden };
}

test('it takes resources parent first, attaches, and closes in reverse order on stop', async () => {
  const ctx = setupTest({});

  await ctx.server.ready;

  const report = await ctx.server.stop();

  expect({ report, log: ctx.log }).toStrictEqual({
    report: { ok: true, cleanupErrors: [] },
    log: ['attach timer', 'close timer', 'close pump', 'close store'],
  });
});

test('it runs a held operation once when the owner approves it twice', async () => {
  const ctx = setupTest({ 'garden.water': 'ask' });

  const app = await ctx.server.ready;

  const run = await app
    .forActor({ id: 'tester', role: 'owner' })
    .run((api) => api.garden.water({ bed: 'north' }));

  const stepID = run.kind === 'held' ? run.pending.id : 'none';

  const answers = [
    await app.owner.answer(stepID, 'approve'),
    await app.owner.answer(stepID, 'approve'),
  ];

  await ctx.server.stop();

  expect({
    kinds: answers.map((answer) => answer.kind),
    waterings: ctx.waterings.count,
  }).toStrictEqual({
    kinds: ['settled', 'already-settled'],
    waterings: 1,
  });
});

test('it refuses a run once the root has stopped', async () => {
  const ctx = setupTest({ 'garden.water': 'allow' });

  const app = await ctx.server.ready;

  await ctx.server.stop();

  const run = await app
    .forActor({ id: 'tester', role: 'owner' })
    .run((api) => api.garden.water({ bed: 'north' }));

  expect(run).toStrictEqual({
    kind: 'stopped',
    steps: [],
    reason: 'not admitted: host is stopping',
  });
});

test('it rejects ready and closes every taken resource when assembly refuses the root', async () => {
  const log: string[] = [];
  const store = { close: () => void log.push('close store') };
  const first = feature('garden', 'First', {});
  const second = feature('garden', 'Second', {});

  const server = start(bundle({ features: [first, second], resources: [store] }), {
    policy: () => 'allow',
  });

  const startup = await server.ready.then(() => 'started').catch(String);
  const report = await server.stop();

  expect({ startup, log, ok: report.ok }).toStrictEqual({
    startup: expect.stringContaining('assembled twice'),
    log: ['close store'],
    ok: false,
  });
});

test('it rejects ready and closes every taken resource when an attach hook throws', async () => {
  const log: string[] = [];
  const store = { close: () => void log.push('close store') };
  const lawn = feature('lawn', 'Mow the lawn', {});

  const mower = bundle({
    features: [lawn],
    attach: (app) => {
      app.forActor({ id: 'mower', role: 'system' }, ['lawn.mow']);
    },
  });

  const server = start(bundle({ features: [mower], resources: [store] }), {
    policy: () => 'allow',
  });

  const startup = await server.ready.then(() => 'started').catch(String);
  const report = await server.stop();

  expect({ startup, log, cleanupErrors: report.cleanupErrors }).toStrictEqual({
    startup: expect.stringContaining('lawn.mow'),
    log: ['close store'],
    cleanupErrors: [],
  });
});

test('it types the started app from the features of the root', async () => {
  const ctx = setupTest({});

  const app = await ctx.server.ready;

  await ctx.server.stop();

  type Api = Parameters<Parameters<ReturnType<typeof app.forActor>['run']>[0]>[0];

  expectTypeOf<Awaited<ReturnType<Api['garden']['water']>>>().toEqualTypeOf<{ bed: string }>();
  expectTypeOf<Api>().not.toHaveProperty('lawn');
});

test('it closes every resource of a root stopped before startup takes them', async () => {
  const log: string[] = [];
  const store = { close: () => void log.push('close store') };
  const pump = { close: () => void log.push('close pump') };

  const server = start(bundle({ features: [], resources: [store, pump] }), {
    policy: () => 'deny',
  });

  const report = await server.stop();

  expect({ log, cleanupErrors: report.cleanupErrors }).toStrictEqual({
    log: ['close pump', 'close store'],
    cleanupErrors: [],
  });
});

test('it closes a resource two bundles share before the resources of either', async () => {
  const log: string[] = [];
  const tank = bundle({ features: [], resources: [{ close: () => void log.push('close tank') }] });

  const north = bundle({
    features: [tank],
    resources: [{ close: () => void log.push('close north') }],
  });

  const south = bundle({
    features: [tank],
    resources: [{ close: () => void log.push('close south') }],
  });

  const server = start(bundle({ features: [north, south] }), { policy: () => 'deny' });

  await server.ready;

  await server.stop();

  expect(log).toStrictEqual(['close tank', 'close south', 'close north']);
});

test('it runs a hook once for each bundle that passes it', async () => {
  const runs = { count: 0 };

  const attach = () => {
    runs.count += 1;
  };

  const server = start(
    bundle({ features: [bundle({ features: [], attach }), bundle({ features: [], attach })] }),
    { policy: () => 'deny' },
  );

  await server.ready;

  await server.stop();

  expect(runs.count).toBe(2);
});

test('it refuses a second start of a root whose resources another start owns', async () => {
  const log: string[] = [];
  const root = bundle({ features: [], resources: [{ close: () => void log.push('close store') }] });
  const first = start(root, { policy: () => 'deny' });

  await first.ready;

  const second = start(root, { policy: () => 'deny' });

  const startup = await second.ready.then(() => 'started').catch(String);

  const closedBeforeFirstStops = [...log];

  await second.stop();
  await first.stop();

  expect({ startup, closedBeforeFirstStops, log }).toStrictEqual({
    startup: expect.stringContaining('belongs to another start'),
    closedBeforeFirstStops: [],
    log: ['close store'],
  });
});

test('it closes the new resources of a root it refuses for a resource another start owns', async () => {
  const log: string[] = [];

  const shared = bundle({
    features: [],
    resources: [{ close: () => void log.push('close shared') }],
  });

  const first = start(shared, { policy: () => 'deny' });

  await first.ready;

  const pump = { close: () => void log.push('close pump') };
  const second = start(bundle({ features: [shared], resources: [pump] }), { policy: () => 'deny' });

  await Promise.allSettled([second.ready]);
  await second.stop();

  const closedBeforeFirstStops = [...log];

  await first.stop();

  expect({ closedBeforeFirstStops, log }).toStrictEqual({
    closedBeforeFirstStops: ['close pump'],
    log: ['close pump', 'close shared'],
  });
});

test('it ignores assembly options that start does not take', async () => {
  const options = { policy: () => 'deny' as const, limits: { maxSteps: 1 } };
  const server = start(bundle({ features: [] }), options);

  const app = await server.ready;

  await server.stop();

  expect(app.limits.maxSteps).toBe(20);
});
