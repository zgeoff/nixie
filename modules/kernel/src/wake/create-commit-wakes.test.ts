import { expect, test } from 'bun:test';
import { z } from 'zod';
import { done } from '../authoring/done.ts';
import { declined } from '../feature-kit/declined.ts';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { startTestHost } from '../test-utils/start-test-host.ts';
import { waitForQuiet } from '../test-utils/wait-for-quiet.ts';

function setupTest() {
  const kit = defineFeature<object>()({
    name: 'garden',
    subjects: { bed: { shortIDPrefix: 'b' } },
    migrations: [],
  });

  const weedings = kit.projection({
    name: 'weedings',
    version: '1',
    kinds: ['garden.weeded'],
    reset: () => Promise.resolve(),
    apply: () => Promise.resolve(),
    forget: () => Promise.resolve(),
  });

  const weed = kit.operation({
    description: 'Weeds a bed.',
    input: z.object({}),
    output: z.null(),
    impact: () => ({ changesData: true, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Weed a bed.', fields: [] }),
    apply: async (tx) => {
      await tx.append({ kind: 'garden.weeded', subject: tx.newSubject('garden.bed') });

      return done(null);
    },
  });

  const weedPort = kit.port(async (tx) => {
    await tx.append({ kind: 'garden.weeded', subject: tx.newSubject('garden.bed') });
  });

  const declinedPort = kit.port(async (tx) => {
    await tx.append({ kind: 'garden.weeded', subject: tx.newSubject('garden.bed') });

    return declined('the bed is frozen');
  });

  type Worker = Parameters<typeof kit.worker>[0];

  const passes = new Map<string, number[]>();

  const start = async (...workers: readonly Worker[]) => {
    const garden = kit.feature({
      operations: { 'garden.weed': weed },
      projections: [weedings],
      workers: workers.map((worker) =>
        kit.worker({
          ...worker,
          pass: (context) => {
            const atMs = [...(passes.get(worker.name) ?? []), context.atMs];

            passes.set(worker.name, atMs);

            // A worker that woke itself would spin and hang the test, so a later pass does nothing.
            return atMs.length > 10 ? Promise.resolve() : worker.pass(context);
          },
        }),
      ),
    });

    const testHost = await startTestHost({ features: [garden], workers: 'running' });

    await waitForQuiet();

    return {
      stop: () => testHost.host.stop(),
      weed: () => testHost.capability().act('garden.weed', {}),
      weedInPort: () => testHost.host.writePorts((wired) => weedPort(wired)),
      weedInDeclinedPort: () => testHost.host.writePorts((wired) => declinedPort(wired)),
      weedAndThrow: () =>
        testHost.write(garden, async (tx) => {
          await tx.append({ kind: 'garden.weeded', subject: tx.newSubject('garden.bed') });

          throw new Error('the hoe broke');
        }),
      writeNothing: () => testHost.write(garden, () => Promise.resolve()),

      // Waits until every loop sleeps before and after the move, so each pass shows its own time.
      advance: async (durationMs: number) => {
        await waitForQuiet();

        testHost.clock.advance(durationMs);

        await waitForQuiet();
      },
    };
  };

  return { start, weedPort, readPasses: (name: string) => passes.get(name) ?? [] };
}

test.each([
  { writer: 'an operation', act: 'weed' },
  { writer: 'a port', act: 'weedInPort' },
] as const)(
  'it runs an opted-in worker again, with the clock still, after $writer commits',
  async (row) => {
    const ctx = setupTest();

    const started = await ctx.start({
      name: 'weeder',
      everyMs: 60_000,
      wakesOnCommit: true,
      pass: () => Promise.resolve(),
    });

    await started.advance(10);
    await started[row.act]();

    await waitForQuiet();

    expect(new Set(ctx.readPasses('weeder'))).toStrictEqual(new Set([0, 10]));
  },
);

test("it runs an opted-in worker again after the kernel records another worker's failure", async () => {
  const ctx = setupTest();

  const started = await ctx.start(
    { name: 'weeder', everyMs: 60_000, wakesOnCommit: true, pass: () => Promise.resolve() },
    { name: 'digger', everyMs: 10, pass: () => Promise.reject(new Error('the spade bent')) },
  );

  await started.advance(10);

  expect(ctx.readPasses('weeder')).toStrictEqual([0, 0, 10]);
});

test('it leaves a worker that did not opt in asleep after a commit', async () => {
  const ctx = setupTest();

  const started = await ctx.start({
    name: 'weeder',
    everyMs: 60_000,
    pass: () => Promise.resolve(),
  });

  await started.weedInPort();
  await started.advance(60_000);

  expect(ctx.readPasses('weeder')).toStrictEqual([0, 60_000]);
});

test('it runs exactly one more pass, with the clock still, for the commits that land during a pass', async () => {
  const ctx = setupTest();
  const gate = Promise.withResolvers<undefined>();

  const started = await ctx.start({
    name: 'weeder',
    everyMs: 60_000,
    wakesOnCommit: true,
    pass: async () => {
      await gate.promise;
    },
  });

  await started.weedInPort();
  await started.weedInPort();

  gate.resolve(undefined);

  await started.advance(60_000);

  expect(ctx.readPasses('weeder')).toStrictEqual([0, 0, 60_000]);
});

test('it runs exactly one pass for a commit that lands while the worker sleeps', async () => {
  const ctx = setupTest();

  const started = await ctx.start({
    name: 'weeder',
    everyMs: 60_000,
    wakesOnCommit: true,
    pass: () => Promise.resolve(),
  });

  await started.weedInPort();
  await started.advance(60_000);

  expect(ctx.readPasses('weeder')).toStrictEqual([0, 0, 60_000]);
});

test.each([
  { ending: 'ends', finish: () => Promise.resolve() },
  { ending: 'fails', finish: () => Promise.reject(new Error('the hose burst')) },
])(
  'it wakes the others only once a worker that wakes them at its end $ending its pass',
  async (row) => {
    const ctx = setupTest();
    const gate = Promise.withResolvers<undefined>();

    const started = await ctx.start(
      { name: 'weeder', everyMs: 60_000, wakesOnCommit: true, pass: () => Promise.resolve() },
      {
        name: 'waterer',
        everyMs: 60_000,
        wakesOthersAtEnd: true,
        pass: async (context) => {
          await context.write((tx) => ctx.weedPort(tx.wired));
          await context.write((tx) => ctx.weedPort(tx.wired));

          await gate.promise;

          return row.finish();
        },
      },
    );

    const duringPass = ctx.readPasses('weeder').length;

    gate.resolve(undefined);

    await started.advance(0);

    expect({ duringPass, isWokenAfter: ctx.readPasses('weeder').length > 1 }).toStrictEqual({
      duringPass: 1,
      isWokenAfter: true,
    });
  },
);

test('it lets a worker whose every pass appends, itself and through a port, sleep until its interval', async () => {
  const ctx = setupTest();

  const started = await ctx.start({
    name: 'weeder',
    everyMs: 60_000,
    wakesOnCommit: true,
    pass: (context) =>
      context.write(async (tx) => {
        await tx.append({ kind: 'garden.weeded', subject: tx.newSubject('garden.bed') });
        await ctx.weedPort(tx.wired);
      }),
  });

  await started.advance(60_000);

  expect(ctx.readPasses('weeder')).toStrictEqual([0, 60_000]);
});

test("it wakes an opted-in worker for another's commit, and not the worker that made it", async () => {
  const ctx = setupTest();
  const gate = Promise.withResolvers<undefined>();

  const started = await ctx.start(
    { name: 'weeder', everyMs: 60_000, wakesOnCommit: true, pass: () => Promise.resolve() },
    {
      name: 'digger',
      everyMs: 60_000,
      wakesOnCommit: true,
      pass: async (context) => {
        await gate.promise;

        await context.write((tx) => ctx.weedPort(tx.wired));
      },
    },
  );

  gate.resolve(undefined);

  await started.advance(0);

  expect({
    weeder: ctx.readPasses('weeder'),
    digger: ctx.readPasses('digger'),
  }).toStrictEqual({ weeder: [0, 0], digger: [0] });
});

test('it retries a failed pass after its back-off, and no sooner for a commit', async () => {
  const ctx = setupTest();

  const started = await ctx.start({
    name: 'weeder',
    everyMs: 60_000,
    backOffMs: 500,
    wakesOnCommit: true,
    pass: () => Promise.reject(new Error('the hoe broke')),
  });

  await started.weedInPort();
  await started.advance(499);
  await started.advance(1);

  expect(ctx.readPasses('weeder')).toStrictEqual([0, 500]);
});

test('it wakes nobody for a write that rolls back, a port that declines or a write that appends nothing', async () => {
  const ctx = setupTest();

  const started = await ctx.start({
    name: 'weeder',
    everyMs: 60_000,
    wakesOnCommit: true,
    pass: () => Promise.resolve(),
  });

  await Promise.allSettled([started.weedAndThrow()]);
  await started.weedInDeclinedPort();
  await started.writeNothing();
  await started.advance(60_000);

  expect(ctx.readPasses('weeder')).toStrictEqual([0, 60_000]);
});

test('it runs a worker at the next due time its pass returned, and not before', async () => {
  const ctx = setupTest();

  const started = await ctx.start({
    name: 'weeder',
    everyMs: 60_000,
    pass: (context) => Promise.resolve({ nextAtMs: context.atMs + 5000 }),
  });

  await started.advance(4999);
  await started.advance(1);

  expect(ctx.readPasses('weeder')).toStrictEqual([0, 5000]);
});

test('it runs a worker at its interval when the next due time is later', async () => {
  const ctx = setupTest();

  const started = await ctx.start({
    name: 'weeder',
    everyMs: 60_000,
    pass: (context) => Promise.resolve({ nextAtMs: context.atMs + 90_000 }),
  });

  await started.advance(60_000);

  expect(ctx.readPasses('weeder')).toStrictEqual([0, 60_000]);
});

test('it waits the back-off after a pass that leaves due work and appends nothing', async () => {
  const ctx = setupTest();

  const started = await ctx.start({
    name: 'weeder',
    everyMs: 60_000,
    backOffMs: 1000,
    pass: () => Promise.resolve({ nextAtMs: 0 }),
  });

  await started.advance(999);
  await started.advance(1);

  expect(ctx.readPasses('weeder')).toStrictEqual([0, 1000]);
});

test('it runs a worker again at once while its passes append and leave due work', async () => {
  const ctx = setupTest();
  const left = { batches: 3 };

  const started = await ctx.start({
    name: 'weeder',
    everyMs: 60_000,
    pass: async (context) => {
      await context.write((tx) => ctx.weedPort(tx.wired));

      left.batches -= 1;

      return { nextAtMs: left.batches > 0 ? context.atMs : null };
    },
  });

  await started.advance(60_000);

  expect(ctx.readPasses('weeder')).toStrictEqual([0, 0, 0, 60_000]);
});

test('it ends a worker that waits for a wake at stop, and no commit runs it again', async () => {
  const ctx = setupTest();
  const gate = Promise.withResolvers<undefined>();

  const started = await ctx.start(
    { name: 'weeder', everyMs: 60_000, wakesOnCommit: true, pass: () => Promise.resolve() },
    {
      name: 'digger',
      everyMs: 60_000,
      pass: async (context) => {
        await gate.promise;

        await context.write((tx) => ctx.weedPort(tx.wired));
      },
    },
  );

  const stopping = started.stop();

  gate.resolve(undefined);

  const report = await stopping;

  await waitForQuiet();

  expect({ report, weeder: ctx.readPasses('weeder') }).toStrictEqual({
    report: { abandoned: [], errors: [] },
    weeder: [0],
  });
});
