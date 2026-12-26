import { expect, test } from 'bun:test';
import type { SubjectRef } from '../core-tier/types.ts';
import { startTestHost } from '../test-utils/start-test-host.ts';
import { buildTestPump } from './test-utils/build-test-pump.ts';
import type { PumpOutside } from './test-utils/build-test-pump.ts';

async function setupTest() {
  const job = { type: 'pump.job', id: 'job-1' } as const;
  const engine = { type: 'pump.engine', id: 'engine-1' } as const;

  const outside: PumpOutside = {
    water: (bed) => Promise.resolve(`watered ${bed}`),
    prepare: () => Promise.resolve(),
    sentence: 'Tend',
    expiresAtMs: null,
    watered: [],
    sown: [],
    rounds: [],
  };

  const pump = buildTestPump(outside);

  const first = await startTestHost({ features: [pump] });

  const running = { host: first };

  await first.write(pump, async (tx) => {
    await tx.append({ kind: 'pump.job-opened', subject: job });
  });

  return {
    job,
    engine,
    everything: { type: 'kernel.everything', id: 'everything' },
    startMs: first.clock.now(),
    clock: first.clock,
    hold: (subject: typeof job | typeof engine) =>
      running.host.write(pump, (tx) => tx.hold(subject, 'limit')),
    release: (subject: typeof job | typeof engine) =>
      running.host.write(pump, (tx) => tx.release(subject, 'limit')),
    pause: () => running.host.capability().act('kernel.pause', {}),
    resume: () => running.host.capability().act('kernel.resume', {}),
    letThrough: (subject: SubjectRef) =>
      running.host.capability().act('kernel.resume', { only: subject }),
    writeRestored: () => running.host.writeRestored({ copyID: 'copy-1', takenAtMs: 500 }),
    forgetJob: () => running.host.write(pump, (tx) => tx.forget(job)),
    restart: async () => {
      running.host = await running.host.restart([buildTestPump(outside)]);
    },
    readPastHolds: (cause: readonly SubjectRef[], afterMs: number) =>
      running.host.read(pump, (tx) => tx.readPastHolds(cause, afterMs)),
  };
}

test('it gives a lifted hold on the cause with its two times', async () => {
  const ctx = await setupTest();

  await ctx.hold(ctx.job);

  ctx.clock.advance(9000);

  await ctx.release(ctx.job);

  const holds = await ctx.readPastHolds([ctx.engine, ctx.job], ctx.startMs);

  expect(holds).toStrictEqual([
    { subject: ctx.job, scope: 'cause', sinceMs: ctx.startMs, untilMs: ctx.startMs + 9000 },
  ]);
});

test('it keeps a lifted hold through a restart and a forget of its subject', async () => {
  const ctx = await setupTest();

  await ctx.hold(ctx.job);

  ctx.clock.advance(9000);

  await ctx.release(ctx.job);
  await ctx.restart();
  await ctx.forgetJob();

  const holds = await ctx.readPastHolds([ctx.job], ctx.startMs);

  expect(holds).toStrictEqual([
    { subject: ctx.job, scope: 'cause', sinceMs: ctx.startMs, untilMs: ctx.startMs + 9000 },
  ]);
});

test('it leaves out a hold that was lifted at the time given or before it', async () => {
  const ctx = await setupTest();

  await ctx.hold(ctx.job);

  ctx.clock.advance(9000);

  await ctx.release(ctx.job);

  const holds = await ctx.readPastHolds([ctx.job], ctx.startMs + 9000);

  expect(holds).toStrictEqual([]);
});

test('it leaves out a hold on a subject the cause does not name', async () => {
  const ctx = await setupTest();

  await ctx.hold(ctx.job);

  ctx.clock.advance(9000);

  await ctx.release(ctx.job);

  const holds = await ctx.readPastHolds([ctx.engine], ctx.startMs);

  expect(holds).toStrictEqual([]);
});

test('it leaves out a hold that still stands', async () => {
  const ctx = await setupTest();

  await ctx.hold(ctx.job);

  ctx.clock.advance(9000);

  const holds = await ctx.readPastHolds([ctx.job], ctx.startMs);

  expect(holds).toStrictEqual([]);
});

test('it gives each hold on one subject that was held twice', async () => {
  const ctx = await setupTest();

  await ctx.hold(ctx.job);

  ctx.clock.advance(1000);

  await ctx.release(ctx.job);

  ctx.clock.advance(1000);

  await ctx.hold(ctx.job);

  ctx.clock.advance(1000);

  await ctx.release(ctx.job);

  const holds = await ctx.readPastHolds([ctx.job], ctx.startMs);

  expect(holds).toStrictEqual([
    { subject: ctx.job, scope: 'cause', sinceMs: ctx.startMs, untilMs: ctx.startMs + 1000 },
    {
      subject: ctx.job,
      scope: 'cause',
      sinceMs: ctx.startMs + 2000,
      untilMs: ctx.startMs + 3000,
    },
  ]);
});

test('it gives a hold on all of nixie beside one on the cause, the earliest first', async () => {
  const ctx = await setupTest();

  await ctx.pause();

  ctx.clock.advance(1000);

  await ctx.hold(ctx.job);

  ctx.clock.advance(1000);

  await ctx.release(ctx.job);

  ctx.clock.advance(1000);

  await ctx.resume();

  const holds = await ctx.readPastHolds([ctx.job], ctx.startMs);

  expect(holds).toStrictEqual([
    {
      subject: ctx.everything,
      scope: 'all',
      sinceMs: ctx.startMs,
      untilMs: ctx.startMs + 3000,
    },
    {
      subject: ctx.job,
      scope: 'cause',
      sinceMs: ctx.startMs + 1000,
      untilMs: ctx.startMs + 2000,
    },
  ]);
});

test('it gives the whole pause for work that was let through it', async () => {
  const ctx = await setupTest();

  await ctx.pause();

  ctx.clock.advance(1000);

  await ctx.letThrough(ctx.job);

  ctx.clock.advance(1000);

  await ctx.resume();

  const holds = await ctx.readPastHolds([ctx.job], ctx.startMs);

  expect(holds).toStrictEqual([
    {
      subject: ctx.everything,
      scope: 'all',
      sinceMs: ctx.startMs,
      untilMs: ctx.startMs + 2000,
    },
  ]);
});

test('it names the copy with the lifted hold of a restored store', async () => {
  const ctx = await setupTest();

  await ctx.writeRestored();

  ctx.clock.advance(9000);

  await ctx.resume();

  const holds = await ctx.readPastHolds([ctx.job], ctx.startMs);

  expect(holds).toStrictEqual([
    {
      subject: ctx.everything,
      scope: 'all',
      sinceMs: ctx.startMs,
      untilMs: ctx.startMs + 9000,
      restored: { copyID: 'copy-1', takenAtMs: 500 },
    },
  ]);
});
