import { expect, onTestFinished, test } from 'bun:test';
import { openLocalKeyRing } from '@heynixie/events';
import { createTestStore } from '@heynixie/storage/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { allowAll } from '../authoring/allow-all.ts';
import { done } from '../authoring/done.ts';
import type { Store } from '../core-tier/types.ts';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { createInstallation } from '../installation/create-installation.ts';
import { openInstallation } from '../installation/open-installation.ts';
import { KERNEL_OWNER } from '../schema/kernel-owner.ts';
import { createTestIDs } from '../test-utils/create-test-ids.ts';
import { manualClock } from '../test-utils/manual-clock.ts';
import { buildTestPlan } from '../test-utils/start-installed-host.ts';
import { waitForQuiet } from '../test-utils/wait-for-quiet.ts';
import type { Feature, LogFields, Policy } from '../types.ts';
import { listOwnerSchemas } from './list-owner-schemas.ts';
import { startHost } from './start-host.ts';

interface GardenTables {
  readonly garden_weedings: { weeding_id: string };
}

interface StartOptions {
  readonly stopTimeoutMs?: number;

  // null starts a plan with no policy, as a distribution that forgot to wire one would.
  readonly policy?: Policy | null;

  // Each scrub fails with the next reason, as when a reader holds the log, until none are left.
  readonly scrubFailures?: readonly (string | null)[];

  // The store's close fails with this reason.
  readonly closeFailure?: string;

  // A service's start throws with this reason.
  readonly serviceFailure?: string;
}

function setupTest() {
  const kit = defineFeature<GardenTables>()({
    name: 'garden',
    subjects: { bed: { shortIDPrefix: 'bed', forget: 'plain' } },
    migrations: [
      {
        name: 'create-weedings',
        up: (db) =>
          db.schema
            .createTable('garden_weedings')
            .addColumn('weeding_id', 'text', (column) => column.primaryKey())
            .execute(),
      },
    ],
  });

  const weedings = kit.projection({
    name: 'weedings',
    version: 1,
    kinds: ['garden.weeded'],
    reset: async (db) => {
      await db.deleteFrom('garden_weedings').execute();
    },
    apply: async (db, event) => {
      await db.insertInto('garden_weedings').values({ weeding_id: event.eventID }).execute();
    },
    forget: async (db, event) => {
      await db.deleteFrom('garden_weedings').where('weeding_id', '=', event.eventID).execute();
    },
  });

  const count = kit.operation({
    description: 'Counts the weedings.',
    input: z.object({}),
    output: z.number(),
    impact: () => ({ changesData: false, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Count the weedings.', fields: [] }),
    apply: async (tx) => {
      const rows = await tx.db.selectFrom('garden_weedings').selectAll().execute();

      return done(rows.length);
    },
  });

  // The service never answers and ignores the abort, as a send that hangs on a dead connection.
  const attempted = Promise.withResolvers<undefined>();
  const attemptAnswers: PromiseWithResolvers<undefined>[] = [];
  const stalled = Promise.withResolvers<undefined>();
  const stallEnd = Promise.withResolvers<undefined>();

  const water = kit.operation({
    description: 'Waters the beds through the irrigation service.',
    input: z.object({}),
    output: z.null(),
    impact: () => ({
      changesData: false,
      undoable: false,
      destinations: [{ kind: 'service', id: 'test-service' }],
      widensAccess: false,
      uses: [],
      price: 0,
    }),
    describe: () => ({ sentence: 'Water the beds.', fields: [] }),
    apply: (tx) => tx.send({ litres: 5 }),
    send: {
      intent: z.object({ litres: z.number() }),
      retry: { kind: 'with-key', windowMs: 60_000 },
      attempt: async () => {
        const answer = Promise.withResolvers<undefined>();

        attemptAnswers.push(answer);
        attempted.resolve(undefined);

        await answer.promise;

        return null;
      },
      record: () => Promise.resolve(),
    },
  });

  // An impact that awaits inside the read its first judgement runs in, which holds the store until
  // it ends.
  const stall = kit.operation({
    description: 'Stalls while it holds the store.',
    input: z.object({}),
    output: z.null(),
    impact: async () => {
      stalled.resolve(undefined);

      await stallEnd.promise;

      return { changesData: false, undoable: true, destinations: [], widensAccess: false };
    },
    describe: () => ({ sentence: 'Stall.', fields: [] }),
    apply: () => Promise.resolve(done(null)),
  });

  // A prepare that waits for the digger and ignores the abort.
  const digStarted = Promise.withResolvers<undefined>();
  const diggerCame = Promise.withResolvers<undefined>();

  const dig = kit.operation({
    description: 'Digs a bed once the digger arrives.',
    input: z.object({}),
    output: z.null(),
    impact: () => ({ changesData: true, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Dig a bed.', fields: [] }),
    prepare: async () => {
      digStarted.resolve(undefined);

      await diggerCame.promise;
    },
    apply: () => Promise.resolve(done(null)),
  });

  type Work = Parameters<typeof kit.worker>[0]['work'];

  const weedBed = kit.port(async (tx) => {
    const bed = tx.newSubject('garden.bed');

    await tx.append({ kind: 'garden.weeded', subject: bed, copies: [], payload: {} });

    return bed;
  });

  type Bed = Awaited<ReturnType<typeof weedBed>>;

  const forgetBed = kit.port(async (tx, bed: Bed) => {
    await tx.forget(bed);
  });

  const clock = manualClock(0);
  const steps: string[] = [];
  const lines: LogFields[] = [];

  // When the gate service started, beside what a test's own worker records.
  const order: string[] = [];

  // Write transactions that have settled, by the mode of the host that ran them.
  const settledWrites = { install: 0, start: 0 };

  const start = async (doWork: Work, options: StartOptions = {}) => {
    const scrubFailures = [...(options.scrubFailures ?? [])];
    const weeder = kit.worker({ name: 'weeder', everyMs: 60_000, work: doWork });

    const garden = kit.feature({
      operations: {
        'garden.count': count,
        'garden.water': water,
        'garden.stall': stall,
        'garden.dig': dig,
      },
      projections: [weedings],
      workers: [weeder],
    });

    const features: readonly Feature[] = [garden];

    const store = await createTestStore(listOwnerSchemas(features));

    const handle = { restarting: false };

    // One ID source across a restart, as a real host's random IDs never repeat.
    const ids = createTestIDs();

    const boot = async (mode: 'install' | 'start') => {
      const withStore: Store = {
        ...store,
        withWriteTransaction: async (work) => {
          try {
            return await store.withWriteTransaction(work);
          } finally {
            settledWrites[mode] += 1;
          }
        },
        scrub: async () => {
          const failure = scrubFailures.shift();

          if (failure !== undefined && failure !== null) {
            steps.push('scrub blocked');
            throw new Error(failure);
          }

          await store.scrub();

          steps.push('scrubbed');
        },
        close: async () => {
          // A restart keeps the store open, as a process restart keeps the database file.
          if (!handle.restarting) {
            await store.close();
          }

          steps.push('store closed');

          if (options.closeFailure !== undefined) {
            throw new Error(options.closeFailure);
          }
        },
      };

      const opening = {
        keyRing: openLocalKeyRing(Uint8Array.from({ length: 32 }, (_, index) => index + 1)),
        clock,
        ids,
        roles: { owner: 'Owner' },
      };

      const plan = buildTestPlan({
        features,
        services: [
          {
            key: 'gate',
            start: () => {
              order.push('gate started');

              if (options.serviceFailure !== undefined) {
                throw new Error(options.serviceFailure);
              }

              return {};
            },
          },
        ],
        policy: options.policy ?? allowAll,
        log: (event, fields) => {
          lines.push({ event, ...fields });
        },
      });

      const planned = options.policy === null ? Object.assign(plan, { policy: null }) : plan;

      if (mode === 'install') {
        await createInstallation(
          { ...store, close: () => Promise.resolve() },
          {
            ...opening,
            build: () => ({ plan: buildTestPlan({ features }), imports: [] }),
            importedActors: [{ role: 'owner', id: 'owner', label: 'Owner' }],
          },
        );
      }

      const installation = await openInstallation(withStore, {
        ...opening,
        rootKeyTexts: [],
        beforeUpgrade: null,
        endUpgrade: null,
      });

      invariant(installation.kind === 'opened', 'the test installation opens');

      const limits =
        options.stopTimeoutMs === undefined ? {} : { stopTimeoutMs: options.stopTimeoutMs };

      const started = await startHost(installation, planned, limits);

      if (started.kind !== 'started') {
        throw new Error(`the host did not start: ${JSON.stringify(started)}`);
      }

      onTestFinished(() => started.host.stop({ graceMs: 0 }));

      return started.host;
    };

    const host = await boot('install');

    return {
      host,
      weedBed: () => host.writePorts((wired) => weedBed(wired)),
      forgetBed: (bed: Bed) => host.writePorts((wired) => forgetBed(wired, bed)),
      readWeedingCount: () =>
        host.capability({ id: 'owner', label: 'Owner' }, ['garden.count']).act('garden.count', {}),
      water: () =>
        host
          .capability({ id: 'owner', label: 'Owner' }, ['garden.water'])
          .act('garden.water', {}, { waitForOutcomeMs: 0 }),
      stall: () =>
        host.capability({ id: 'owner', label: 'Owner' }, ['garden.stall']).act('garden.stall', {}),
      dig: () =>
        host.capability({ id: 'owner', label: 'Owner' }, ['garden.dig']).act('garden.dig', {}),
      stopAndRestart: async (graceMs = 0) => {
        handle.restarting = true;

        const report = await host.stop({ graceMs });

        await boot('start');

        return report;
      },
      readSend: () =>
        store.withReadTransaction((tx) =>
          KERNEL_OWNER.toTables(tx)
            .selectFrom('kernel_sends')
            .select(['state', 'attempts'])
            .executeTakeFirstOrThrow(),
        ),
    };
  };

  return {
    clock,
    steps,
    order,
    lines,
    settledWrites,
    attempted: attempted.promise,
    answerAttempt: () => attemptAnswers.shift()?.resolve(undefined),
    stalled: stalled.promise,
    digStarted: digStarted.promise,
    bringDigger: () => {
      diggerCame.resolve(undefined);
    },
    endStall: () => {
      stallEnd.resolve(undefined);
    },
    start,
  };
}

test("#stop waits for a running worker's work and lets it write before it closes the store", async () => {
  const ctx = setupTest();
  const entered = Promise.withResolvers<undefined>();
  const finish = Promise.withResolvers<undefined>();

  const started = await ctx.start(async (context) => {
    entered.resolve(undefined);

    await finish.promise;

    await context.write((tx) =>
      tx.append({
        kind: 'garden.weeded',
        subject: tx.newSubject('garden.bed'),
        copies: [],
        payload: {},
      }),
    );

    ctx.steps.push('weeded');
  });

  await entered.promise;

  const stopping = started.host.stop({ graceMs: 0 });

  finish.resolve(undefined);

  const report = await stopping;

  expect({ report, steps: ctx.steps }).toStrictEqual({
    report: { abandoned: [], errors: [] },
    steps: ['scrubbed', 'weeded', 'scrubbed', 'store closed'],
  });
});

test("#stop lets a worker's round under way commit within the grace, and starts no other round", async () => {
  const ctx = setupTest();
  const entered = Promise.withResolvers<undefined>();
  const finish = Promise.withResolvers<undefined>();

  const started = await ctx.start(async (context) => {
    ctx.steps.push('round');
    entered.resolve(undefined);

    await finish.promise;

    await context.write((tx) =>
      tx.append({
        kind: 'garden.weeded',
        subject: tx.newSubject('garden.bed'),
        copies: [],
        payload: {},
      }),
    );

    ctx.steps.push(
      `weeded, closing ${String(context.closing.aborted)}, aborted ${String(context.signal.aborted)}`,
    );

    // More work is due at once.
    return { nextAtMs: context.atMs };
  });

  await entered.promise;

  const stopping = started.host.stop({ graceMs: 30_000 });

  ctx.clock.advance(29_999);
  finish.resolve(undefined);

  const report = await stopping;

  expect({ report, steps: ctx.steps }).toStrictEqual({
    report: { abandoned: [], errors: [] },
    steps: ['scrubbed', 'round', 'weeded, closing true, aborted false', 'scrubbed', 'store closed'],
  });
});

test("#stop aborts the signal of a worker's round once the grace is over, and no sooner", async () => {
  const ctx = setupTest();
  const entered = Promise.withResolvers<undefined>();
  const aborted = Promise.withResolvers<undefined>();

  const started = await ctx.start(async (context) => {
    context.signal.addEventListener('abort', () => {
      ctx.steps.push(`aborted at ${String(ctx.clock.now())}`);
      aborted.resolve(undefined);
    });

    entered.resolve(undefined);

    await aborted.promise;
  });

  await entered.promise;

  const stopping = started.host.stop({ graceMs: 30_000 });

  ctx.clock.advance(29_999);

  await waitForQuiet();

  ctx.clock.advance(1);

  const report = await stopping;

  expect({ report, steps: ctx.steps }).toStrictEqual({
    report: {
      abandoned: [],
      errors: ['grace: work under way outlived the 30000 ms a stop allows, so it was aborted'],
    },
    steps: ['scrubbed', 'aborted at 30000', 'scrubbed', 'store closed'],
  });
});

test('#stop attempts no send that work under way queues during the grace', async () => {
  const ctx = setupTest();
  const entered = Promise.withResolvers<undefined>();
  const finish = Promise.withResolvers<undefined>();
  const seen: unknown[] = [];

  const started = await ctx.start(async (context) => {
    entered.resolve(undefined);

    await finish.promise;

    const watered = await context.act('garden.water', {});

    await waitForQuiet();

    const send = await started.readSend();

    seen.push(watered.kind, send);
  });

  await entered.promise;

  const stopping = started.host.stop({ graceMs: 30_000 });

  finish.resolve(undefined);

  const report = await stopping;

  expect({ report, seen }).toStrictEqual({
    report: { abandoned: [], errors: [] },
    seen: ['sending', { state: 'queued', attempts: 0 }],
  });
});

test('#stop lets a send attempt under way record its outcome within the grace', async () => {
  const ctx = setupTest();

  const started = await ctx.start(() => Promise.resolve());

  await started.water();

  await ctx.attempted;

  const stopping = started.stopAndRestart(30_000);

  await waitForQuiet();

  ctx.answerAttempt();

  const report = await stopping;
  const send = await started.readSend();

  expect({ report, send }).toStrictEqual({
    report: { abandoned: [], errors: [] },
    send: { state: 'done', attempts: 1 },
  });
});

test('#stop leaves a send queued when the rules allow its attempt only after the stop began', async () => {
  const ctx = setupTest();
  const finish = Promise.withResolvers<undefined>();
  const asked = Promise.withResolvers<undefined>();
  const allowed = Promise.withResolvers<undefined>();
  const seen: unknown[] = [];

  const started = await ctx.start(
    async () => {
      await finish.promise;
      await waitForQuiet();

      const send = await started.readSend();

      seen.push(send);
    },
    {
      policy: async (_wired, input) => {
        if (input.check.kind === 'attempt') {
          asked.resolve(undefined);

          await allowed.promise;
        }

        return allowAll();
      },
    },
  );

  await started.water();

  await asked.promise;

  const stopping = started.host.stop({ graceMs: 30_000 });

  allowed.resolve(undefined);
  finish.resolve(undefined);

  const report = await stopping;

  expect({ report, seen, lines: ctx.lines }).toStrictEqual({
    report: { abandoned: [], errors: [] },
    seen: [{ state: 'queued', attempts: 0 }],
    lines: [],
  });
});

test('#stop joins the stop under way when a worker stops nixie as it hears the first', async () => {
  const ctx = setupTest();
  const entered = Promise.withResolvers<undefined>();
  const finish = Promise.withResolvers<undefined>();
  const joined: Promise<unknown>[] = [];

  const started = await ctx.start(async (context) => {
    context.closing.addEventListener('abort', () => {
      joined.push(started.host.stop({ graceMs: 0 }));
    });

    entered.resolve(undefined);

    await finish.promise;

    ctx.steps.push(`aborted ${String(context.signal.aborted)}`);
  });

  await entered.promise;

  const stopping = started.host.stop({ graceMs: 30_000 });

  await waitForQuiet();

  finish.resolve(undefined);

  const reports = await Promise.all([stopping, ...joined]);

  expect({ reports, steps: ctx.steps }).toStrictEqual({
    reports: [
      { abandoned: [], errors: [] },
      { abandoned: [], errors: [] },
    ],
    steps: ['scrubbed', 'aborted false', 'scrubbed', 'store closed'],
  });
});

test('#stop lets a prepare under way finish and its action commit within the grace', async () => {
  const ctx = setupTest();

  const started = await ctx.start(() => Promise.resolve());

  const digging = started.dig();

  await ctx.digStarted;

  const stopping = started.host.stop({ graceMs: 30_000 });

  ctx.bringDigger();

  const [result, report] = await Promise.all([digging, stopping]);

  expect({ result, report }).toStrictEqual({
    result: { kind: 'done', actionID: expect.any(String), value: null, sources: [], changed: '' },
    report: { abandoned: [], errors: [] },
  });
});

test("#stop lets a caller's action under way commit within the grace", async () => {
  const ctx = setupTest();

  const started = await ctx.start(() => Promise.resolve());

  const acting = started.stall();

  await ctx.stalled;

  const stopping = started.host.stop({ graceMs: 30_000 });

  ctx.endStall();

  const [result, report] = await Promise.all([acting, stopping]);

  expect({ result, report }).toStrictEqual({
    result: { kind: 'done', actionID: expect.any(String), value: null, sources: [] },
    report: { abandoned: [], errors: [] },
  });
});

test("#stop abandons a worker's work that outlives the stop timeout, and still closes the store", async () => {
  const ctx = setupTest();
  const entered = Promise.withResolvers<undefined>();

  const started = await ctx.start(
    async () => {
      entered.resolve(undefined);

      await new Promise<void>(() => {});
    },
    { stopTimeoutMs: 20 },
  );

  await entered.promise;

  const stopping = started.host.stop({ graceMs: 0 });

  ctx.clock.advance(20);

  const report = await stopping;

  expect({ report, steps: ctx.steps }).toStrictEqual({
    report: { abandoned: ['garden.weeder'], errors: [] },
    steps: ['scrubbed', 'scrubbed', 'store closed'],
  });
});

test("#stop keeps a worker's work that ends before the stop timeout has passed", async () => {
  const ctx = setupTest();
  const entered = Promise.withResolvers<undefined>();
  const finish = Promise.withResolvers<undefined>();

  const started = await ctx.start(
    async () => {
      entered.resolve(undefined);

      await finish.promise;
    },
    { stopTimeoutMs: 20 },
  );

  await entered.promise;

  const stopping = started.host.stop({ graceMs: 0 });

  ctx.clock.advance(19);

  const polls = { count: 0 };

  await waitFor(() => {
    polls.count += 1;

    expect(polls.count).toBeGreaterThan(3);
  });

  finish.resolve(undefined);

  const report = await stopping;

  expect(report).toStrictEqual({ abandoned: [], errors: [] });
});

test("#stop refuses a write from a worker's work that outlived the stop timeout, and reports no failure for it", async () => {
  const ctx = setupTest();
  const entered = Promise.withResolvers<undefined>();
  const gate = Promise.withResolvers<undefined>();
  const wrote = Promise.withResolvers<unknown>();

  const started = await ctx.start(
    async (context) => {
      entered.resolve(undefined);

      await gate.promise;

      const write = context.write((tx) =>
        tx.append({
          kind: 'garden.weeded',
          subject: tx.newSubject('garden.bed'),
          copies: [],
          payload: {},
        }),
      );

      wrote.resolve(write);

      await write;
    },
    { stopTimeoutMs: 20 },
  );

  await entered.promise;

  const stopping = started.host.stop({ graceMs: 0 });

  ctx.clock.advance(20);

  await stopping;

  gate.resolve(undefined);

  const refusal = await wrote.promise.catch((error: unknown) => error);

  await new Promise((resolve) => {
    setImmediate(resolve);
  });

  expect({ refusal, lines: ctx.lines }).toStrictEqual({
    refusal: new Error('the host stopped, so work that outlived the stop timeout cannot write'),
    lines: [],
  });
});

test('#stop scrubs the store once more before it closes it', async () => {
  const ctx = setupTest();

  const started = await ctx.start(() => Promise.resolve());

  ctx.steps.length = 0;

  const report = await started.host.stop({ graceMs: 0 });

  expect({ report, steps: ctx.steps }).toStrictEqual({
    report: { abandoned: [], errors: [] },
    steps: ['scrubbed', 'store closed'],
  });
});

test('#stop reports a scrub that a reader blocks, and still closes the store', async () => {
  const ctx = setupTest();

  const started = await ctx.start(() => Promise.resolve(), {
    scrubFailures: [null, 'the write-ahead log is busy'],
  });

  const report = await started.host.stop({ graceMs: 0 });

  expect({ report, steps: ctx.steps }).toStrictEqual({
    report: { abandoned: [], errors: ['scrub: the write-ahead log is busy'] },
    steps: ['scrubbed', 'scrub blocked', 'store closed'],
  });
});

test('#stop returns the same report to a second stop, and closes the store once', async () => {
  const ctx = setupTest();

  const started = await ctx.start(() => Promise.resolve());
  const first = await started.host.stop({ graceMs: 0 });
  const second = await started.host.stop({ graceMs: 0 });

  expect({
    first,
    second,
    closes: ctx.steps.filter((step) => step === 'store closed'),
  }).toStrictEqual({
    first: { abandoned: [], errors: [] },
    second: { abandoned: [], errors: [] },
    closes: ['store closed'],
  });
});

test('#readHeadSeq reads 0 for a new log, and the seq of the newest event once an action records one', async () => {
  const ctx = setupTest();

  const started = await ctx.start(() => Promise.resolve());
  const before = await started.host.readHeadSeq();

  await started.readWeedingCount();

  const after = await started.host.readHeadSeq();

  expect(before).toBe(0);
  expect(after).toBeGreaterThan(0);
});

test('#stop abandons a prepare that outlives the stop timeout, and answers its action stopped as begun', async () => {
  const ctx = setupTest();

  const started = await ctx.start(() => Promise.resolve(), { stopTimeoutMs: 20 });

  const digging = started.dig();

  await ctx.digStarted;

  const stopping = started.host.stop({ graceMs: 0 });

  ctx.clock.advance(20);

  const report = await stopping;
  const result = await digging;

  expect({ report, result }).toStrictEqual({
    report: { abandoned: ['prepare of garden.dig'], errors: [] },
    result: { kind: 'stopped', hasBegun: true },
  });
});

test('#act answers stopped, with nothing begun, after stop', async () => {
  const ctx = setupTest();

  const started = await ctx.start(() => Promise.resolve());

  await started.host.stop({ graceMs: 0 });

  const result = await started.readWeedingCount();

  expect(result).toStrictEqual({ kind: 'stopped', hasBegun: false });
});

test('#stop answers a call still waiting on its policy with stopped, with nothing begun', async () => {
  const ctx = setupTest();

  const started = await ctx.start(() => Promise.resolve(), {
    policy: () => new Promise(() => {}),
  });

  const pending = started.readWeedingCount();

  await started.host.stop({ graceMs: 0 });

  const result = await pending;

  expect(result).toStrictEqual({ kind: 'stopped', hasBegun: false });
});

test('#stop returns after the stop timeout when an abandoned worker holds its read open', async () => {
  const ctx = setupTest();
  const entered = Promise.withResolvers<undefined>();
  const release = Promise.withResolvers<undefined>();

  onTestFinished(() => {
    release.resolve(undefined);
  });

  const started = await ctx.start(
    (context) =>
      context.read(async () => {
        entered.resolve(undefined);

        await release.promise;
      }),
    { stopTimeoutMs: 20 },
  );

  await entered.promise;

  const stopping = started.host.stop({ graceMs: 0 });

  await waitFor(async () => {
    ctx.clock.advance(20);

    const settled = await Promise.race([stopping, Promise.resolve(null)]);

    expect(settled).not.toBeNull();
  });

  const report = await stopping;

  expect({ report, steps: ctx.steps }).toStrictEqual({
    report: {
      abandoned: ['kernel.due', 'garden.weeder'],
      errors: [
        'close: a transaction still holds the store past the stop timeout, so the store closes once it ends; stop again to wait for that close',
      ],
    },
    steps: ['scrubbed'],
  });
});

test('#stop closes the store once an abandoned worker lets go, and refuses the write queued behind it', async () => {
  const ctx = setupTest();
  const entered = Promise.withResolvers<undefined>();
  const release = Promise.withResolvers<undefined>();
  const queued = Promise.withResolvers<unknown>();

  onTestFinished(() => {
    release.resolve(undefined);
  });

  const started = await ctx.start(
    async (context) => {
      const held = context.read(async () => {
        entered.resolve(undefined);

        await release.promise;
      });

      queued.resolve(
        context.write((tx) =>
          tx.append({
            kind: 'garden.weeded',
            subject: tx.newSubject('garden.bed'),
            copies: [],
            payload: {},
          }),
        ),
      );

      await held;
    },
    { stopTimeoutMs: 20 },
  );

  await entered.promise;

  const first = started.host.stop({ graceMs: 0 });

  await waitFor(async () => {
    ctx.clock.advance(20);

    const settled = await Promise.race([first, Promise.resolve(null)]);

    expect(settled).not.toBeNull();
  });

  await first;

  release.resolve(undefined);

  const report = await started.host.stop({ graceMs: 0 });
  const refusal = await queued.promise.catch((error: unknown) => error);

  expect({ report, refusal, steps: ctx.steps, lines: ctx.lines }).toStrictEqual({
    report: { abandoned: ['kernel.due', 'garden.weeder'], errors: [] },
    refusal: new Error(
      'the host stopped, so a write that starts after its stop timeout cannot commit',
    ),
    steps: ['scrubbed', 'scrubbed', 'store closed'],
    lines: [{ event: 'kernel.stop_failed', step: 'close' }],
  });
});

test('#stop reports a close that fails after an abandoned worker lets go, to the next stop', async () => {
  const ctx = setupTest();
  const entered = Promise.withResolvers<undefined>();
  const release = Promise.withResolvers<undefined>();

  onTestFinished(() => {
    release.resolve(undefined);
  });

  const started = await ctx.start(
    (context) =>
      context.read(async () => {
        entered.resolve(undefined);

        await release.promise;
      }),
    { stopTimeoutMs: 20, closeFailure: 'the disk went away' },
  );

  await entered.promise;

  const first = started.host.stop({ graceMs: 0 });

  await waitFor(async () => {
    ctx.clock.advance(20);

    const settled = await Promise.race([first, Promise.resolve(null)]);

    expect(settled).not.toBeNull();
  });

  await first;

  release.resolve(undefined);

  const report = await started.host.stop({ graceMs: 0 });

  expect(report).toStrictEqual({
    abandoned: ['kernel.due', 'garden.weeder'],
    errors: ['close: the disk went away'],
  });
});

test('#stop lets a read still open at the stop timeout finish within one more, then closes the store', async () => {
  const ctx = setupTest();
  const entered = Promise.withResolvers<undefined>();
  const finish = Promise.withResolvers<undefined>();

  const started = await ctx.start(
    (context) =>
      context.read(async () => {
        entered.resolve(undefined);

        await finish.promise;
      }),
    { stopTimeoutMs: 20 },
  );

  await entered.promise;

  const stopping = started.host.stop({ graceMs: 0 });

  ctx.clock.advance(20);

  const polls = { count: 0 };

  await waitFor(() => {
    polls.count += 1;

    expect(polls.count).toBeGreaterThan(3);
  });

  finish.resolve(undefined);

  const report = await stopping;

  expect({ report, steps: ctx.steps }).toStrictEqual({
    report: { abandoned: [], errors: [] },
    steps: ['scrubbed', 'scrubbed', 'store closed'],
  });
});

test('#stop reports a close that fails', async () => {
  const ctx = setupTest();

  const started = await ctx.start(() => Promise.resolve(), {
    closeFailure: 'the disk went away',
  });

  const report = await started.host.stop({ graceMs: 0 });

  expect(report).toStrictEqual({ abandoned: [], errors: ['close: the disk went away'] });
});

test('#stop closes the store while a send attempt ignores the abort', async () => {
  const ctx = setupTest();

  const started = await ctx.start(() => Promise.resolve(), { stopTimeoutMs: 20 });

  await started.water();

  await ctx.attempted;

  const stopping = started.host.stop({ graceMs: 0 });

  await waitFor(async () => {
    ctx.clock.advance(20);

    const settled = await Promise.race([stopping, Promise.resolve(null)]);

    expect(settled).not.toBeNull();
  });

  const report = await stopping;

  expect({ report, steps: ctx.steps }).toStrictEqual({
    report: { abandoned: [], errors: ['sends: a send attempt outlived the stop timeout'] },
    steps: ['scrubbed', 'scrubbed', 'store closed'],
  });
});

test('#stop keeps its report when a send attempt it gave up on returns later', async () => {
  const ctx = setupTest();

  const started = await ctx.start(() => Promise.resolve(), { stopTimeoutMs: 20 });

  await started.water();

  await ctx.attempted;

  const stopping = started.host.stop({ graceMs: 0 });

  await waitFor(async () => {
    ctx.clock.advance(20);

    const settled = await Promise.race([stopping, Promise.resolve(null)]);

    expect(settled).not.toBeNull();
  });

  const first = await stopping;

  ctx.answerAttempt();

  await new Promise((resolve) => {
    setImmediate(resolve);
  });

  const second = await started.host.stop({ graceMs: 0 });

  expect({ second, lines: ctx.lines }).toStrictEqual({
    second: first,
    lines: [{ event: 'kernel.stop_failed', step: 'sends', timeoutMs: 20 }],
  });
});

test('#stop returns within twice the stop timeout while an impact holds the store, and closes it after', async () => {
  const ctx = setupTest();

  onTestFinished(() => {
    ctx.endStall();
  });

  const started = await ctx.start(() => Promise.resolve(), { stopTimeoutMs: 20 });

  // The due loop's first round ends before the impact takes the store, so it is not still working.
  await waitForQuiet();

  const acting = started.stall();

  await ctx.stalled;

  const stopping = started.host.stop({ graceMs: 0 });

  await waitFor(async () => {
    ctx.clock.advance(20);

    const settled = await Promise.race([stopping, Promise.resolve(null)]);

    expect(settled).not.toBeNull();
  });

  const first = await stopping;

  ctx.endStall();

  await acting;

  const second = await started.host.stop({ graceMs: 0 });

  expect({ first, second, steps: ctx.steps }).toStrictEqual({
    first: {
      abandoned: [],
      errors: [
        'close: a transaction still holds the store past the stop timeout, so the store closes once it ends; stop again to wait for that close',
      ],
    },
    second: { abandoned: [], errors: [] },
    steps: ['scrubbed', 'scrubbed', 'store closed'],
  });
});

test('#start starts every service before the first worker does its work', async () => {
  const ctx = setupTest();

  await ctx.start(() => {
    ctx.order.push('work');

    return Promise.resolve();
  });

  await waitFor(() => {
    expect(ctx.order).toContain('work');
  });

  expect(ctx.order).toStrictEqual(['gate started', 'work']);
});

test('#start closes the store and releases each feature when a service cannot start, so a later start works', async () => {
  const ctx = setupTest();

  await Promise.allSettled([ctx.start(async () => {}, { serviceFailure: 'the gate is locked' })]);

  const again = await ctx.start(async () => {});
  const count = await again.readWeedingCount();

  expect({ closed: ctx.steps.includes('store closed'), count }).toStrictEqual({
    closed: true,
    count: { kind: 'done', actionID: expect.any(String), value: 0, sources: [] },
  });
});

test('#start queues a retry of a send the last stop gave up on, and the late return of its attempt changes nothing', async () => {
  const ctx = setupTest();

  const started = await ctx.start(() => Promise.resolve(), { stopTimeoutMs: 20 });

  await started.water();

  await ctx.attempted;

  const restarting = started.stopAndRestart();

  await waitFor(async () => {
    ctx.clock.advance(20);

    const settled = await Promise.race([restarting, Promise.resolve(null)]);

    expect(settled).not.toBeNull();
  });

  const report = await restarting;
  const afterRestart = await started.readSend();

  const lateWrites = ctx.settledWrites.install;

  ctx.answerAttempt();

  await waitFor(() => {
    expect(ctx.settledWrites.install).toBe(lateWrites + 1);
  });

  const afterLateReturn = await started.readSend();

  expect({ report, afterRestart, afterLateReturn, lines: ctx.lines }).toStrictEqual({
    report: { abandoned: [], errors: ['sends: a send attempt outlived the stop timeout'] },
    afterRestart: { state: 'queued', attempts: 1 },
    afterLateReturn: { state: 'queued', attempts: 1 },
    lines: [{ event: 'kernel.stop_failed', step: 'sends', timeoutMs: 20 }],
  });
});

test('#shortIDs.resolve finds no subject for the short ID of a subject that was forgotten', async () => {
  const ctx = setupTest();

  const started = await ctx.start(async () => {});
  const bed = await started.weedBed();
  const shortID = await started.host.shortIDs.readShortID(bed);

  invariant(shortID !== null, 'a bed with an event has a short ID');

  await started.forgetBed(bed);

  const resolved = await started.host.shortIDs.resolve(shortID);

  expect(resolved).toBeNull();
});

test('#start refuses a plan with no policy, and closes its store', async () => {
  const ctx = setupTest();

  const [started] = await Promise.allSettled([ctx.start(async () => {}, { policy: null })]);

  expect({ started, steps: ctx.steps }).toMatchObject({
    started: {
      status: 'rejected',
      reason: { message: expect.stringContaining('start needs a policy') },
    },
    steps: ['store closed'],
  });
});
