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
    subjects: {
      bed: { shortIDPrefix: 'bed', forget: 'plain' },
      cutting: { shortIDPrefix: 'cut', forget: 'plain' },
      graft: { shortIDPrefix: 'grf', forget: 'plain' },
    },
    migrations: [],
  });

  const weedings = kit.projection({
    name: 'weedings',
    version: 1,
    kinds: ['garden.weeded', 'garden.watered'],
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

  const rounds = new Map<string, number[]>();

  const start = async (...workers: readonly Worker[]) => {
    const garden = kit.feature({
      operations: { 'garden.weed': weed },
      projections: [weedings],
      workers: workers.map((worker) =>
        kit.worker({
          ...worker,
          work: (context) => {
            const atMs = [...(rounds.get(worker.name) ?? []), context.atMs];

            rounds.set(worker.name, atMs);

            // A worker that woke itself would spin and hang the test, so its later rounds do nothing.
            return atMs.length > 10 ? Promise.resolve() : worker.work(context);
          },
        }),
      ),
    });

    const testHost = await startTestHost({ features: [garden], workers: 'running' });

    await waitForQuiet();

    return {
      stop: () => testHost.host.stop({ graceMs: 0 }),
      weed: () => testHost.capability().act('garden.weed', {}),
      weedInPort: () => testHost.host.writePorts((wired) => weedPort(wired)),
      weedInDeclinedPort: () => testHost.host.writePorts((wired) => declinedPort(wired)),
      weedAndThrow: () =>
        testHost.write(garden, async (tx) => {
          await tx.append({ kind: 'garden.weeded', subject: tx.newSubject('garden.bed') });

          throw new Error('the hoe broke');
        }),
      writeNothing: () => testHost.write(garden, () => Promise.resolve()),
      weedWithCutting: () =>
        testHost.write(garden, async (tx) => {
          const bed = tx.newSubject('garden.bed');

          await tx.append({ kind: 'garden.weeded', subject: bed });

          const cutting = tx.newSubject('garden.cutting');

          await tx.append({
            kind: 'garden.weeded',
            subject: cutting,
            references: [{ role: 'copies', target: bed }],
          });

          // The quote and the cutting both survive forgetting the bed.
          await tx.append({
            kind: 'garden.weeded',
            subject: tx.newSubject('garden.graft'),
            references: [{ role: 'quotes', target: cutting }],
          });

          return bed;
        }),
      forget: (bedID: string) =>
        testHost.write(garden, (tx) => tx.forget({ type: 'garden.bed', id: bedID })),
      drop: (bedID: string) =>
        testHost.write(garden, (tx) => tx.dropWords({ type: 'garden.bed', id: bedID })),
      pause: () => testHost.capability().act('kernel.pause', {}),
      resume: () => testHost.capability().act('kernel.resume', {}),

      // Waits until every loop sleeps before and after the move, so each worker shows its own time.
      advance: async (durationMs: number) => {
        await waitForQuiet();

        testHost.clock.advance(durationMs);

        await waitForQuiet();
      },
    };
  };

  return { start, weedPort, readRounds: (name: string) => rounds.get(name) ?? [] };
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
      wakesOn: { kinds: ['garden.weeded'] },
      work: () => Promise.resolve(),
    });

    await started.advance(10);
    await started[row.act]();

    await waitForQuiet();

    expect(new Set(ctx.readRounds('weeder'))).toStrictEqual(new Set([0, 10]));
  },
);

test("it runs a worker that wakes on worker subjects again as the kernel logs another worker's first failure and that it keeps failing, and not for the next", async () => {
  const ctx = setupTest();

  const started = await ctx.start(
    {
      name: 'weeder',
      everyMs: 60_000,
      wakesOn: { subjectTypes: ['kernel.worker'] },
      work: () => Promise.resolve(),
    },
    { name: 'digger', everyMs: 10, work: () => Promise.reject(new Error('the spade bent')) },
  );

  await started.advance(10);
  await started.advance(10);

  expect(ctx.readRounds('weeder')).toStrictEqual([0, 0, 10]);
});

test.each([
  { wakesOn: { kinds: ['garden.weeded'] }, by: 'its kind' },
  { wakesOn: { subjectTypes: ['garden.bed'] }, by: 'its subject type' },
])('it runs a worker again for a commit that touched $by', async (row) => {
  const ctx = setupTest();

  const started = await ctx.start({
    name: 'weeder',
    everyMs: 60_000,
    wakesOn: row.wakesOn,
    work: () => Promise.resolve(),
  });

  await started.weedInPort();

  await waitForQuiet();

  expect(ctx.readRounds('weeder')).toStrictEqual([0, 0]);
});

test.each([
  { wakesOn: { kinds: ['garden.watered'] }, by: 'another kind' },
  { wakesOn: { subjectTypes: ['garden.graft'] }, by: 'another subject type' },
])('it leaves a worker that wakes on $by asleep after a commit', async (row) => {
  const ctx = setupTest();

  const started = await ctx.start({
    name: 'weeder',
    everyMs: 60_000,
    wakesOn: row.wakesOn,
    work: () => Promise.resolve(),
  });

  await started.weedInPort();
  await started.advance(60_000);

  expect(ctx.readRounds('weeder')).toStrictEqual([0, 60_000]);
});

test.each([
  { subjectType: 'garden.cutting', copy: 'a copy of the bed' },
  { subjectType: 'garden.graft', copy: 'a quote of that copy' },
])('it leaves a worker for $copy alone when the bed is forgotten', async (row) => {
  const ctx = setupTest();

  const started = await ctx.start({
    name: 'grafter',
    everyMs: 60_000,
    wakesOn: { subjectTypes: [row.subjectType] },
    work: () => Promise.resolve(),
  });

  const bed = await started.weedWithCutting();

  await started.advance(10);
  await started.forget(bed.id);

  await waitForQuiet();

  expect(ctx.readRounds('grafter')).toStrictEqual([0, 0]);
});

test('it runs a worker that waits on a hold for everything again after any commit', async () => {
  const ctx = setupTest();

  const started = await ctx.start({
    name: 'weeder',
    everyMs: 60_000,
    wakesOn: { kinds: ['garden.watered'] },
    work: () => Promise.resolve(),
  });

  await started.pause();
  await started.advance(60_000);
  await started.resume();

  await waitForQuiet();

  expect(ctx.readRounds('weeder')).toStrictEqual([0, 60_000]);
});

test('it refuses to start a worker that wakes on a kind no projection of its feature lists', async () => {
  const ctx = setupTest();

  const started = ctx.start({
    name: 'weeder',
    everyMs: 60_000,
    wakesOn: { kinds: ['garden.mulched'] },
    work: () => Promise.resolve(),
  });

  await expect(started).rejects.toThrow(/wakes on garden\.mulched/u);
});

test('it leaves a worker that did not opt in asleep after a commit', async () => {
  const ctx = setupTest();

  const started = await ctx.start({
    name: 'weeder',
    everyMs: 60_000,
    work: () => Promise.resolve(),
  });

  await started.weedInPort();
  await started.advance(60_000);

  expect(ctx.readRounds('weeder')).toStrictEqual([0, 60_000]);
});

test('it does exactly one more round, with the clock still, for the commits that land during a round', async () => {
  const ctx = setupTest();
  const gate = Promise.withResolvers<undefined>();

  const started = await ctx.start({
    name: 'weeder',
    everyMs: 60_000,
    wakesOn: { kinds: ['garden.weeded'] },
    work: async () => {
      await gate.promise;
    },
  });

  await started.weedInPort();
  await started.weedInPort();

  gate.resolve(undefined);

  await started.advance(60_000);

  expect(ctx.readRounds('weeder')).toStrictEqual([0, 0, 60_000]);
});

test('it does exactly one round for a commit that lands while the worker sleeps', async () => {
  const ctx = setupTest();

  const started = await ctx.start({
    name: 'weeder',
    everyMs: 60_000,
    wakesOn: { kinds: ['garden.weeded'] },
    work: () => Promise.resolve(),
  });

  await started.weedInPort();
  await started.advance(60_000);

  expect(ctx.readRounds('weeder')).toStrictEqual([0, 0, 60_000]);
});

test.each([
  { ending: 'ends', finish: () => Promise.resolve() },
  { ending: 'fails', finish: () => Promise.reject(new Error('the hose burst')) },
])(
  'it wakes the others only once a worker that wakes them at its end $ending its round',
  async (row) => {
    const ctx = setupTest();
    const gate = Promise.withResolvers<undefined>();

    const started = await ctx.start(
      {
        name: 'weeder',
        everyMs: 60_000,
        wakesOn: { kinds: ['garden.weeded'] },
        work: () => Promise.resolve(),
      },
      {
        name: 'waterer',
        everyMs: 60_000,
        batchesWakes: true,
        work: async (context) => {
          await context.write((tx) => ctx.weedPort(tx.wired));
          await context.write((tx) => ctx.weedPort(tx.wired));

          await gate.promise;

          return row.finish();
        },
      },
    );

    const duringRound = ctx.readRounds('weeder').length;

    gate.resolve(undefined);

    await started.advance(0);

    expect({ duringRound, isWokenAfter: ctx.readRounds('weeder').length > 1 }).toStrictEqual({
      duringRound: 1,
      isWokenAfter: true,
    });
  },
);

test('it lets a worker whose every round appends, itself and through a port, sleep until its interval', async () => {
  const ctx = setupTest();

  const started = await ctx.start({
    name: 'weeder',
    everyMs: 60_000,
    wakesOn: { kinds: ['garden.weeded'] },
    work: (context) =>
      context.write(async (tx) => {
        await tx.append({ kind: 'garden.weeded', subject: tx.newSubject('garden.bed') });
        await ctx.weedPort(tx.wired);
      }),
  });

  await started.advance(60_000);

  expect(ctx.readRounds('weeder')).toStrictEqual([0, 60_000]);
});

test("it wakes an opted-in worker for another's commit, and not the worker that made it", async () => {
  const ctx = setupTest();
  const gate = Promise.withResolvers<undefined>();

  const started = await ctx.start(
    {
      name: 'weeder',
      everyMs: 60_000,
      wakesOn: { kinds: ['garden.weeded'] },
      work: () => Promise.resolve(),
    },
    {
      name: 'digger',
      everyMs: 60_000,
      wakesOn: { kinds: ['garden.weeded'] },
      work: async (context) => {
        await gate.promise;

        await context.write((tx) => ctx.weedPort(tx.wired));
      },
    },
  );

  gate.resolve(undefined);

  await started.advance(0);

  expect({
    weeder: ctx.readRounds('weeder'),
    digger: ctx.readRounds('digger'),
  }).toStrictEqual({ weeder: [0, 0], digger: [0] });
});

test('it retries failed work after its back-off, and no sooner for a commit', async () => {
  const ctx = setupTest();

  const started = await ctx.start({
    name: 'weeder',
    everyMs: 60_000,
    backOffMs: 500,
    wakesOn: { kinds: ['garden.weeded'] },
    work: () => Promise.reject(new Error('the hoe broke')),
  });

  await started.weedInPort();
  await started.advance(499);
  await started.advance(1);

  expect(ctx.readRounds('weeder')).toStrictEqual([0, 500]);
});

test('it wakes nobody for a write that rolls back, a port that declines or a write that appends nothing', async () => {
  const ctx = setupTest();

  const started = await ctx.start({
    name: 'weeder',
    everyMs: 60_000,
    wakesOn: { kinds: ['garden.weeded'] },
    work: () => Promise.resolve(),
  });

  await Promise.allSettled([started.weedAndThrow()]);
  await started.weedInDeclinedPort();
  await started.writeNothing();
  await started.advance(60_000);

  expect(ctx.readRounds('weeder')).toStrictEqual([0, 60_000]);
});

test('it runs a worker at the next due time its work returned, and not before', async () => {
  const ctx = setupTest();

  const started = await ctx.start({
    name: 'weeder',
    everyMs: 60_000,
    work: (context) => Promise.resolve({ nextAtMs: context.atMs + 5000 }),
  });

  await started.advance(4999);
  await started.advance(1);

  expect(ctx.readRounds('weeder')).toStrictEqual([0, 5000]);
});

test('it runs a worker at its interval when the next due time is later', async () => {
  const ctx = setupTest();

  const started = await ctx.start({
    name: 'weeder',
    everyMs: 60_000,
    work: (context) => Promise.resolve({ nextAtMs: context.atMs + 90_000 }),
  });

  await started.advance(60_000);

  expect(ctx.readRounds('weeder')).toStrictEqual([0, 60_000]);
});

test('it waits the back-off after work that leaves due work and appends nothing', async () => {
  const ctx = setupTest();

  const started = await ctx.start({
    name: 'weeder',
    everyMs: 60_000,
    backOffMs: 1000,
    work: () => Promise.resolve({ nextAtMs: 0 }),
  });

  await started.advance(999);
  await started.advance(1);

  expect(ctx.readRounds('weeder')).toStrictEqual([0, 1000]);
});

test('it runs a worker again at once while its rounds append and leave due work', async () => {
  const ctx = setupTest();
  const left = { batches: 3 };

  const started = await ctx.start({
    name: 'weeder',
    everyMs: 60_000,
    work: async (context) => {
      await context.write((tx) => ctx.weedPort(tx.wired));

      left.batches -= 1;

      return { nextAtMs: left.batches > 0 ? context.atMs : null };
    },
  });

  await started.advance(60_000);

  expect(ctx.readRounds('weeder')).toStrictEqual([0, 0, 0, 60_000]);
});

test('it ends a worker that waits for a wake at stop, and no commit runs it again', async () => {
  const ctx = setupTest();
  const gate = Promise.withResolvers<undefined>();

  const started = await ctx.start(
    {
      name: 'weeder',
      everyMs: 60_000,
      wakesOn: { kinds: ['garden.weeded'] },
      work: () => Promise.resolve(),
    },
    {
      name: 'digger',
      everyMs: 60_000,
      work: async (context) => {
        await gate.promise;

        await context.write((tx) => ctx.weedPort(tx.wired));
      },
    },
  );

  const stopping = started.stop();

  gate.resolve(undefined);

  const report = await stopping;

  await waitForQuiet();

  expect({ report, weeder: ctx.readRounds('weeder') }).toStrictEqual({
    report: { abandoned: [], errors: [] },
    weeder: [0],
  });
});

test.each([
  { forgets: true, rounds: [0, 20] },
  { forgets: ['garden.bed'], rounds: [0, 20] },
  { forgets: ['garden.cutting'], rounds: [0] },
] as const)(
  'it wakes on the first matching forget and ignores drops and writes for $forgets',
  async (row) => {
    const ctx = setupTest();

    const started = await ctx.start({
      name: 'watcher',
      everyMs: 60_000,
      wakesOn: { forgets: row.forgets },
      work: () => Promise.resolve(),
    });

    const bed = await started.weedWithCutting();

    await started.advance(10);
    await started.drop(bed.id);
    await started.advance(10);
    await started.forget(bed.id);
    await started.advance(10);
    await started.forget(bed.id);

    await waitForQuiet();

    expect(ctx.readRounds('watcher')).toStrictEqual([...row.rounds]);
  },
);
