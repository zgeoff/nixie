import { expect, onTestFinished, test } from 'bun:test';
import { openLocalKeyRing } from '@heynixie/events';
import { createTestStore } from '@heynixie/storage/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { done } from '../authoring/done.ts';
import { createKernelPorts } from '../feature-kit/create-kernel-ports.ts';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { listOwnerSchemas } from '../host/list-owner-schemas.ts';
import { startHost } from '../host/start-host.ts';
import { createInstallation } from '../installation/create-installation.ts';
import { openInstallation } from '../installation/open-installation.ts';
import type {
  ActionResult,
  Feature,
  Impact,
  InvalidInput,
  LogFields,
  Scope,
  Service,
  ServiceContext,
  WriteTx,
} from '../types.ts';
import { buildMarket } from './build-market.ts';
import { buildTestService } from './build-test-service.ts';
import type { TestUse } from './build-test-service.ts';
import { createTestIDs } from './create-test-ids.ts';
import { manualClock } from './manual-clock.ts';
import { buildTestPlan, startInstalledHost } from './start-installed-host.ts';
import { startTestHost } from './start-test-host.ts';
import { waitForQuiet } from './wait-for-quiet.ts';

interface GardenScope extends Scope {
  readonly name: 'garden';
  readonly tables: object;
  readonly subjects: 'garden.bed';
}

interface PostScope extends Scope {
  readonly name: 'post';
  readonly tables: object;
  readonly subjects: 'post.letter';
}

function setupTest() {
  const counts = { checks: 0, rounds: 0 };

  const inside: Impact = {
    changesData: true,
    undoable: true,
    destinations: [],
    widensAccess: false,
  };

  // A garden that hands the notes service each of its transactions in its own way.
  const buildGarden = (
    notes: TestUse<GardenScope>,
    reach: (tx: WriteTx<GardenScope>) => Promise<string>,
  ): Feature => {
    const kit = defineFeature<object>()({
      name: 'garden',
      subjects: { bed: { shortIDPrefix: 'bed', forget: 'plain' } },
      migrations: [],
      uses: { notes },
    });

    const bedName = z.object({ name: z.string() });

    return kit.feature({
      operations: {
        'garden.reach': kit.operation({
          description: 'Lets the notes service work in this action.',
          input: z.object({}),
          output: z.string(),
          impact: () => inside,
          describe: () => ({ sentence: 'Reach', fields: [] }),
          apply: async (tx) => {
            const reached = await kit.uses.notes.write(tx.wired, reach);

            return done(reached);
          },
        }),
        'garden.share': kit.operation({
          description: 'Lets someone else into the garden.',
          input: z.object({}),
          output: z.boolean().nullable(),
          impact: () => ({ ...inside, widensAccess: true }),
          describe: () => ({ sentence: 'Share the garden', fields: [] }),
          apply: (tx) => Promise.resolve(done(kit.uses.notes.readWidensAccess(tx))),
        }),
        'garden.plant': kit.operation({
          description: 'Plants a bed.',
          input: bedName,
          output: z.null(),
          impact: () => inside,
          describe: () => ({ sentence: 'Plant a bed', fields: [] }),
          check: () => {
            counts.checks += 1;

            return Promise.resolve(undefined);
          },
          apply: () => Promise.resolve(done(null)),
        }),
      },
      workers: [
        kit.worker({
          name: 'weeder',
          everyMs: 60_000,
          work: () => {
            counts.rounds += 1;

            return Promise.resolve();
          },
        }),
      ],
    });
  };

  // A service whose owner rings, as whoever acts.
  const buildChime = (start: Service['start']) => {
    const kit = defineFeature<object>()({ name: 'chime', subjects: {}, migrations: [] });

    const owner = kit.feature({
      operations: {
        'chime.ring': kit.operation({
          description: 'Rings the chime.',
          input: z.object({}),
          output: z.string(),
          impact: () => inside,
          describe: () => ({ sentence: 'Ring', fields: [] }),
          apply: (tx) => Promise.resolve(done(tx.action.actor.id)),
        }),
      },
    });

    return buildTestService({ key: 'chime', owner, start });
  };

  const clock = manualClock(0);
  const keyRing = openLocalKeyRing(Uint8Array.from({ length: 32 }, (_, index) => index + 1));

  // Starts on a store of its own and counts each time start migrates it.
  const startCounting = async (features: readonly Feature[], services: readonly Service[]) => {
    const store = await createTestStore(listOwnerSchemas(features));

    const migrations = { count: 0 };
    const opening = { keyRing, clock, ids: createTestIDs(), roles: { owner: 'Owner' } };

    await createInstallation(
      { ...store, close: () => Promise.resolve() },
      { ...opening, build: () => ({ plan: buildTestPlan({ features: [] }) }) },
    );

    const installation = await openInstallation(
      {
        ...store,
        runMigrations: (owners, nowMs) => {
          migrations.count += 1;

          return store.runMigrations(owners, nowMs);
        },
      },
      { ...opening, rootKeyTexts: [] },
    );

    invariant(installation.kind === 'opened', 'the test installation opens');

    // Only what the start itself migrates counts.
    migrations.count = 0;

    const result = await startHost(installation, buildTestPlan({ features, services }));

    return { result, migrations: migrations.count };
  };

  // Starts on a store of its own, and keeps each line of the start's log.
  const startWatched = async (services: readonly Service[]) => {
    const store = await createTestStore([]);

    const lines: LogFields[] = [];

    onTestFinished(() => store.close());

    const opening = { keyRing, clock, ids: createTestIDs(), roles: { owner: 'Owner' } };

    await createInstallation(
      { ...store, close: () => Promise.resolve() },
      {
        ...opening,
        build: () => ({ plan: buildTestPlan({ features: [], services }) }),
      },
    );

    const starting = startInstalledHost(store, {
      ...opening,
      features: [],
      services,
      log: (event, fields) => {
        lines.push({ event, ...fields });
      },
    });

    return { starting, lines };
  };

  return { counts, buildGarden, buildChime, startCounting, startWatched, clock };
}

test('it hands a service what its access picks of a feature transaction', async () => {
  const ctx = setupTest();

  const notes = buildTestService({
    key: 'notes',
    access: { write: (tx) => ({ derived: tx.derived }) },
  });

  const garden = ctx.buildGarden(notes.buildUse<GardenScope>(), (tx) =>
    Promise.resolve(typeof tx.derived.read),
  );

  const testHost = await startTestHost({ features: [garden], services: [notes.service] });
  const result = await testHost.capability().actByName('garden.reach', {});

  expect(result).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    sources: [],
    value: 'function',
    changed: '',
  });
});

test('it throws when a service reaches past its access in a feature transaction', async () => {
  const ctx = setupTest();

  const notes = buildTestService({
    key: 'notes',
    access: { write: (tx) => ({ derived: tx.derived }) },
  });

  const garden = ctx.buildGarden(notes.buildUse<GardenScope>(), async (tx) => {
    await tx.append({ kind: 'garden.noted', subject: tx.newSubject('garden.bed') });

    return 'noted';
  });

  const testHost = await startTestHost({ features: [garden], services: [notes.service] });
  const result = await testHost.capability().actByName('garden.reach', {});

  expect(result).toMatchObject({
    kind: 'failed',
    reason: expect.stringMatching(/the notes service may not use append/u),
  });
});

test('it refuses wired to a service whose picker hands it out', async () => {
  const ctx = setupTest();

  const notes = buildTestService({
    key: 'notes',
    access: { write: () => ({ wired: 'any port' }) },
  });

  const garden = ctx.buildGarden(notes.buildUse<GardenScope>(), (tx) =>
    Promise.resolve(JSON.stringify(tx.wired)),
  );

  const testHost = await startTestHost({ features: [garden], services: [notes.service] });
  const result = await testHost.capability().actByName('garden.reach', {});

  expect(result).toMatchObject({
    kind: 'failed',
    reason: expect.stringMatching(/the notes service may not use wired/u),
  });
});

test("it runs a service that another service's owner uses in that owner's transaction", async () => {
  const stamps = buildTestService({
    key: 'stamps',
    access: { write: (tx) => ({ append: tx.append, newSubject: tx.newSubject }) },
  });

  const kit = defineFeature<object>()({
    name: 'post',
    subjects: { letter: { shortIDPrefix: 'let', forget: 'plain' } },
    migrations: [],
    uses: { stamps: stamps.buildUse<PostScope>() },
  });

  const owner = kit.feature({
    operations: {
      'post.send': kit.operation({
        description: 'Sends a letter.',
        input: z.object({}),
        output: z.string(),
        impact: () => ({
          changesData: true,
          undoable: true,
          destinations: [],
          widensAccess: false,
        }),
        describe: () => ({ sentence: 'Send a letter', fields: [] }),
        apply: async (tx) => {
          const stamped = await kit.uses.stamps.write(tx.wired, (stampTx) =>
            stampTx.append({ kind: 'post.stamped', subject: stampTx.newSubject('post.letter') }),
          );

          return done(stamped.kind);
        },
      }),
    },
    inMemory: [
      {
        name: 'post.stamps',
        kinds: ['post.stamped'],
        apply: () => {},
        forget: () => {},
        clear: () => {},
      },
    ],
  });

  const post = buildTestService({ key: 'post', owner });

  const testHost = await startTestHost({ features: [], services: [stamps.service, post.service] });
  const result = await testHost.capability().act('post.send', {});

  expect(result).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    sources: [{ type: 'post.letter', id: expect.any(String) }],
    value: 'post.stamped',
    changed: '',
  });
});

test('it binds the use that a listed use runs on to the same feature', async () => {
  const ctx = setupTest();
  const stamps = buildTestService({ key: 'stamps' });
  const notes = buildTestService({ key: 'notes' });
  const under = stamps.buildUse<GardenScope>();
  const garden = ctx.buildGarden(notes.buildUse(under), () => Promise.resolve('reached'));

  await startTestHost({ features: [garden], services: [notes.service, stamps.service] });

  expect(under.readFeature()).toBe('garden');
});

test('it asks each service about an input before the operation checks it', async () => {
  const ctx = setupTest();

  const notes = buildTestService({
    key: 'notes',
    checkInput: (input) => {
      const isWeeds = z.object({ name: z.literal('weeds') }).safeParse(input.value).success;

      const issues: InvalidInput[] = isWeeds
        ? [{ kind: 'invalid', path: ['name'], message: 'nobody plants weeds' }]
        : [];

      return Promise.resolve(issues);
    },
  });

  const garden = ctx.buildGarden(notes.buildUse<GardenScope>(), () => Promise.resolve('reached'));

  const testHost = await startTestHost({ features: [garden], services: [notes.service] });
  const result = await testHost.capability().actByName('garden.plant', { name: 'weeds' });

  expect({ result, checks: ctx.counts.checks }).toStrictEqual({
    result: { kind: 'invalid', issues: [{ path: ['name'], message: 'nobody plants weeds' }] },
    checks: 0,
  });
});

test('it asks each service about the input of an operation that has no check of its own', async () => {
  const ctx = setupTest();

  const notes = buildTestService({
    key: 'notes',
    checkInput: () =>
      Promise.resolve([{ kind: 'invalid', path: [], message: 'the gate is shut' } as const]),
  });

  const garden = ctx.buildGarden(notes.buildUse<GardenScope>(), () => Promise.resolve('reached'));

  const testHost = await startTestHost({ features: [garden], services: [notes.service] });
  const result = await testHost.capability().actByName('garden.reach', {});

  expect(result).toStrictEqual({
    kind: 'invalid',
    issues: [{ path: [], message: 'the gate is shut' }],
  });
});

test("it names the service whose input check throws in the action's failure", async () => {
  const ctx = setupTest();

  const notes = buildTestService({
    key: 'notes',
    checkInput: () => Promise.reject(new Error('the notebook is locked')),
  });

  const garden = ctx.buildGarden(notes.buildUse<GardenScope>(), () => Promise.resolve('reached'));

  const testHost = await startTestHost({ features: [garden], services: [notes.service] });
  const result = await testHost.capability().actByName('garden.plant', { name: 'rose' });

  expect({ result, checks: ctx.counts.checks }).toStrictEqual({
    result: {
      kind: 'failed',
      actionID: expect.any(String),
      reason: 'the notes service failed to check the input of garden.plant: the notebook is locked',
    },
    checks: 0,
  });
});

test("it hands a service the action's word on access with the transaction", async () => {
  const ctx = setupTest();
  const notes = buildTestService({ key: 'notes' });
  const garden = ctx.buildGarden(notes.buildUse<GardenScope>(), () => Promise.resolve('reached'));

  const testHost = await startTestHost({ features: [garden], services: [notes.service] });
  const result = await testHost.capability().actByName('garden.share', {});

  expect(result).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    sources: [],
    value: true,
    changed: '',
  });
});

test('it starts no worker and hands over no host until every service is ready', async () => {
  const ctx = setupTest();
  const ready = Promise.withResolvers<undefined>();
  const notes = buildTestService({ key: 'notes', start: () => ({ ready: ready.promise }) });
  const garden = ctx.buildGarden(notes.buildUse<GardenScope>(), () => Promise.resolve('reached'));
  const state = { isStarted: false };

  onTestFinished(async () => {
    ready.resolve(undefined);

    await starting;
  });

  const starting = (async () => {
    await startTestHost({ features: [garden], services: [notes.service], workers: 'running' });

    state.isStarted = true;
  })();

  await waitForQuiet();

  expect({ isStarted: state.isStarted, rounds: ctx.counts.rounds }).toStrictEqual({
    isStarted: false,
    rounds: 0,
  });
});

test('it keeps no failure uncut of a secret that a service loads before it is ready', async () => {
  const known: string[] = [];
  const ready = Promise.withResolvers<undefined>();

  const notes = buildTestService({
    key: 'notes',
    start: () => ({
      ready: (async () => {
        await ready.promise;

        known.push('turnip-7');
      })(),
    }),
  });

  const kit = defineFeature<object>()({ name: 'hose', subjects: {}, migrations: [] });

  const sprayer = kit.worker({
    name: 'sprayer',
    everyMs: 60_000,
    work: () => Promise.reject(new Error('the hose leaks turnip-7')),
  });

  const starting = startTestHost({
    features: [kit.feature({ operations: {}, workers: [sprayer] })],
    services: [notes.service],
    workers: 'running',
    scrubText: (text) => known.reduce((cut, secret) => cut.replaceAll(secret, '[cut]'), text),
  });

  await waitForQuiet();

  ready.resolve(undefined);

  const testHost = await starting;

  await waitFor(async () => {
    const failures = await testHost.readKindPayloads('kernel.worker-failed');

    expect(failures).toHaveLength(1);
  });

  const failures = await testHost.readKindPayloads('kernel.worker-failed');

  expect(failures).toStrictEqual([
    { kind: 'present', payload: { reason: 'the hose leaks [cut]' } },
  ]);
});

test('it refuses a feature that uses a service the plan leaves out, before anything migrates', async () => {
  const ctx = setupTest();
  const notes = buildTestService({ key: 'notes' });
  const garden = ctx.buildGarden(notes.buildUse<GardenScope>(), () => Promise.resolve('reached'));

  const started = await ctx.startCounting([garden], []);

  expect(started).toStrictEqual({
    result: {
      kind: 'refused',
      reason: 'installation',
      detail:
        "garden uses the service notes, which the plan does not turn on; add it to the plan's services",
    },
    migrations: 0,
  });
});

test("it refuses the start a service's check refuses, before anything migrates", async () => {
  const ctx = setupTest();
  const notes = buildTestService({ key: 'notes', check: () => 'it keeps no notes for a garden' });
  const garden = ctx.buildGarden(notes.buildUse<GardenScope>(), () => Promise.resolve('reached'));

  const started = await ctx.startCounting([garden], [notes.service]);

  expect(started).toStrictEqual({
    result: {
      kind: 'refused',
      reason: 'installation',
      detail: 'the service notes refuses: it keeps no notes for a garden',
    },
    migrations: 0,
  });
});

test("it runs a service's worker as the service's owner", async () => {
  const ctx = setupTest();
  const rang: ActionResult[] = [];

  const chime = ctx.buildChime(() => ({
    workers: [
      {
        name: 'ringer',
        everyMs: 60_000,
        work: async (round) => {
          const rung = await round.act('chime.ring', {});

          rang.push(rung);
        },
      },
    ],
  }));

  const testHost = await startTestHost({ features: [], services: [chime.service] });

  await testHost.runWorker('chime.ringer');

  expect(rang).toStrictEqual([
    { kind: 'done', actionID: expect.any(String), sources: [], value: 'system/chime', changed: '' },
  ]);
});

test('it refuses a service a capability in its start', async () => {
  const ctx = setupTest();
  const refused: string[] = [];
  const ports = createKernelPorts();

  const chime = ctx.buildChime((_uses, context) => {
    expect('capability' in context).toBe(false);

    try {
      ports.capability('owner', ['chime.ring'], []);
    } catch (error) {
      refused.push(String(error));
    }

    return {};
  });

  await startTestHost({ features: [], services: [chime.service], ports });

  expect(refused).toStrictEqual([expect.stringMatching(/before every service has started/u)]);
});

test("it grants a service a capability from its worker's round", async () => {
  const ctx = setupTest();
  const rang: ActionResult[] = [];
  const ports = createKernelPorts();

  const chime = ctx.buildChime(() => ({
    workers: [
      {
        name: 'ringer',
        everyMs: 60_000,
        work: async () => {
          const capability = ports.capability('owner', ['chime.ring'], []);

          const rung = await capability.actByName('chime.ring', {});

          rang.push(rung);
        },
      },
    ],
  }));

  const testHost = await startTestHost({ features: [], services: [chime.service], ports });

  await testHost.runWorker('chime.ringer');

  expect(rang).toStrictEqual([
    { kind: 'done', actionID: expect.any(String), sources: [], value: 'owner', changed: '' },
  ]);
});

test('it finds an installed operation for a service as a model has it', async () => {
  const held: { context: ServiceContext | null } = { context: null };

  const notes = buildTestService({
    key: 'notes',
    start: (_uses, context) => {
      held.context = context;

      return {};
    },
  });

  await startTestHost({ features: [buildMarket()], services: [notes.service] });

  expect(held.context?.findListing('market.open')).toStrictEqual({
    operation: 'market.open',
    group: { name: 'market', about: null },
    toolName: 'market_open',
    description: 'Opens a stall.',
    isFromOutside: false,
    input: expect.any(Object),
    output: expect.any(Object),
    refusal: null,
    effects: expect.any(Array),
    content: null,
    pins: {},
  });
});

test('it finds nothing for a service once an operation has gone', async () => {
  const held: { context: ServiceContext | null } = { context: null };

  const notes = buildTestService({
    key: 'notes',
    start: (_uses, context) => {
      held.context = context;

      return {};
    },
  });

  const testHost = await startTestHost({ features: [buildMarket()], services: [notes.service] });

  const you = testHost.capability();

  await you.act('market.open', { name: 'kiosk', words: ['greet'] });
  await you.act('market.close', { name: 'kiosk', words: ['greet'] });

  expect(held.context?.findListing('kiosk.greet')).toBeNull();
});

test('it stops each service as the host stops', async () => {
  const stopped: string[] = [];

  const notes = buildTestService({
    key: 'notes',
    start: () => ({
      stop: () => {
        stopped.push('notes');

        return Promise.resolve([]);
      },
    }),
  });

  const testHost = await startTestHost({ features: [], services: [notes.service] });

  await testHost.host.stop({ graceMs: 0 });

  expect(stopped).toStrictEqual(['notes']);
});

test('it fails the start and stops each service when the ready of a service fails', async () => {
  const stopped: string[] = [];

  const notes = buildTestService({
    key: 'notes',
    start: () => ({
      ready: Promise.reject(new Error('the notebook is locked')),
      stop: () => {
        stopped.push('notes');

        return Promise.resolve([]);
      },
    }),
  });

  const starting = startTestHost({ features: [], services: [notes.service] });

  const settled = await Promise.allSettled([starting]);

  expect({ settled, stopped }).toStrictEqual({
    settled: [{ status: 'rejected', reason: new Error('the notebook is locked') }],
    stopped: ['notes'],
  });
});

test('it names a service that is still not ready 10 s into the start once, and keeps waiting for it', async () => {
  const ctx = setupTest();

  const notes = buildTestService({
    key: 'notes',
    start: () => ({ ready: Promise.withResolvers<undefined>().promise }),
  });

  const watched = await ctx.startWatched([notes.service]);

  await waitFor(() => {
    ctx.clock.advance(10_000);

    expect(watched.lines).toHaveLength(1);
  });

  ctx.clock.advance(60_000);

  const settled = await Promise.race([watched.starting, Promise.resolve('waiting')]);

  expect({ lines: watched.lines, settled }).toStrictEqual({
    lines: [{ event: 'kernel.service_not_ready', service: 'notes', waitedMs: 10_000 }],
    settled: 'waiting',
  });
});

test('it names no service that gets ready within 10 s of the start', async () => {
  const ctx = setupTest();
  const ready = Promise.withResolvers<undefined>();
  const notes = buildTestService({ key: 'notes', start: () => ({ ready: ready.promise }) });

  const watched = await ctx.startWatched([notes.service]);

  ctx.clock.advance(5000);
  ready.resolve(undefined);

  const started = await watched.starting;

  invariant(started.kind === 'started', 'the host started');
  onTestFinished(() => started.host.stop({ graceMs: 0 }));

  ctx.clock.advance(60_000);

  expect(watched.lines).toStrictEqual([]);
});

test('it fails the start and stops each started service when a later service throws in its start', async () => {
  const stopped: string[] = [];

  const notes = buildTestService({
    key: 'notes',
    start: () => ({
      stop: () => {
        stopped.push('notes');

        return Promise.resolve([]);
      },
    }),
  });

  const stamps = buildTestService({
    key: 'stamps',
    start: () => {
      throw new Error('the stamp album is missing');
    },
  });

  const starting = startTestHost({ features: [], services: [notes.service, stamps.service] });

  const settled = await Promise.allSettled([starting]);

  expect({ settled, stopped }).toStrictEqual({
    settled: [{ status: 'rejected', reason: new Error('the stamp album is missing') }],
    stopped: ['notes'],
  });
});
