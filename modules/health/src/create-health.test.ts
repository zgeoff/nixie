import { expect, onTestFinished, test } from 'bun:test';
import { openLocalKeyRing } from '@heynixie/events';
import { createKernelPorts } from '@heynixie/kernel';
import type { HealthCheck, PartReport } from '@heynixie/kernel';
import {
  createTestIDs,
  manualClock,
  startInstalledHost,
  waitForQuiet,
} from '@heynixie/kernel/test-utils';
import { createTestStore } from '@heynixie/storage/test-utils';
import { threads } from '@heynixie/threads';
import { timers } from '@heynixie/timers';
import invariant from 'tiny-invariant';
import { createHealth } from './create-health.ts';
import type { PartCheck } from './types.ts';

function setupTest() {
  const clock = manualClock(Date.UTC(2031, 2, 3, 9));
  const logged: unknown[] = [];

  return {
    clock,
    logged,

    // A report of one thing that is wrong, which a later try may mend.
    buildBroken: (text: string): PartReport => ({
      isReady: false,
      issues: [{ key: 'pump', text, needsUser: false }],
    }),
    buildCheck: (
      part: string,
      check: HealthCheck['check'],
      options: Partial<Pick<HealthCheck, 'weight' | 'everyMs'>> = {},
    ): HealthCheck => ({ part, weight: 'dependency', check, ...options }),

    // Moves the time, then waits until each check due by then has ended or waits on the clock.
    advance: async (durationMs: number) => {
      clock.advance(durationMs);

      await waitForQuiet();
    },
    start: async (checks: readonly PartCheck[]) => {
      const health = createHealth({ checks, clock });

      const store = await createTestStore([]);

      const ports = createKernelPorts();

      const started = await startInstalledHost(store, {
        ports,
        isNew: true,
        keyRing: openLocalKeyRing(Uint8Array.from({ length: 32 }, (_, index) => index + 3)),
        clock,
        ids: createTestIDs(),
        roles: { owner: 'Owner' },
        services: [
          timers.create(),
          threads.create({
            capability: ports.capability,
            worker: () => Promise.resolve({ kind: 'stopped' }),
            operationsFor: () => [],
            isKindNamed: () => true,
            wakeLimit: { times: 4 },
          }),
        ],
        features: [health.feature],
        log: (event, fields, level) => {
          logged.push([event, fields, level ?? 'info']);
        },
      });

      invariant(started.kind === 'started', 'the host did not start');

      const host = started.host;
      const stop = () => host.stop({ graceMs: 0 });

      onTestFinished(async () => {
        await stop();
      });

      const owner = started.actors['owner'];

      invariant(owner !== undefined, 'the host has no owner');

      await waitForQuiet();

      return {
        ...health,
        stop,
        you: host.capability(owner, ['health.read', 'kernel.pause']),
      };
    },
  };
}

test("it isn't ready when a check's last answer is older than three of its intervals", async () => {
  const ctx = setupTest();

  const health = await ctx.start([
    ctx.buildCheck('pump', () => Promise.resolve({ isReady: true }), {
      weight: 'required',
      everyMs: 10_000,
    }),
  ]);

  // Its loop ends here, as a loop that died would.
  await health.stop();

  ctx.clock.advance(30_000);

  const atThree = health.readReport();

  ctx.clock.advance(1);

  expect([atThree, health.readReport()]).toStrictEqual([
    { status: 'ready', parts: [{ part: 'pump', isReady: true }] },
    {
      status: 'unready',
      parts: [{ part: 'pump', isReady: false, reason: 'the last check of the part is too old' }],
    },
  ]);
});

test('it reports a part unready before its first check ends', async () => {
  const ctx = setupTest();

  const health = await ctx.start([
    ctx.buildCheck('pump', () => Promise.withResolvers<never>().promise, { weight: 'required' }),
  ]);

  expect(health.readReport()).toStrictEqual({
    status: 'unready',
    parts: [{ part: 'pump', isReady: false, reason: 'the part is not checked yet' }],
  });
});

test('it reports a part as not checked yet until its first look has ended, however long that takes, and logs nothing of it', async () => {
  const ctx = setupTest();

  const looked: { hasEnded: boolean; report: PartReport } = {
    hasEnded: false,
    report: { isReady: true },
  };

  const health = await ctx.start([
    {
      ...ctx.buildCheck('pump', () => Promise.resolve(looked.report)),
      hasLooked: () => looked.hasEnded,
    },
  ]);

  await ctx.advance(300_000);

  const before = health.readReport();

  looked.hasEnded = true;
  looked.report = { isReady: true, note: 'Primed.' };

  await ctx.advance(1000);

  expect({ before, after: health.readReport(), logged: ctx.logged }).toStrictEqual({
    before: {
      status: 'degraded',
      parts: [{ part: 'pump', isReady: false, reason: 'the part is not checked yet' }],
    },
    after: { status: 'ready', parts: [{ part: 'pump', isReady: true, note: 'Primed.' }] },
    logged: [],
  });
});

test('it reports what a check finds wrong before the first look has ended, and checks the part again soon after', async () => {
  const ctx = setupTest();
  const looked = { hasEnded: false, reason: 'the pump is dry' };

  const health = await ctx.start([
    {
      ...ctx.buildCheck('pump', () => Promise.resolve(ctx.buildBroken(looked.reason))),
      hasLooked: () => looked.hasEnded,
    },
  ]);

  const before = health.readReport().parts;

  looked.hasEnded = true;
  looked.reason = 'the pump is dry. Last primed at noon.';

  await ctx.advance(1000);

  expect({ before, after: health.readReport().parts }).toStrictEqual({
    before: [{ part: 'pump', isReady: false, reason: 'the pump is dry' }],
    after: [{ part: 'pump', isReady: false, reason: 'the pump is dry. Last primed at noon.' }],
  });
});

test('it reports a check that never settles as unready once the timeout passes', async () => {
  const ctx = setupTest();
  const signals: AbortSignal[] = [];

  const health = await ctx.start([
    ctx.buildCheck('pump', (signal) => {
      signals.push(signal);

      return Promise.withResolvers<never>().promise;
    }),
  ]);

  await ctx.advance(2000);

  expect({
    report: health.readReport(),
    cut: signals.map((signal) => signal.aborted),
  }).toStrictEqual({
    report: {
      status: 'degraded',
      parts: [{ part: 'pump', isReady: false, reason: 'the check took longer than 2000 ms' }],
    },
    cut: [true],
  });
});

test('it starts no other check of a part until the slow one ends, and then checks it again', async () => {
  const ctx = setupTest();
  const checks: PromiseWithResolvers<PartReport>[] = [];

  const health = await ctx.start([
    ctx.buildCheck('pump', () => {
      const check = Promise.withResolvers<PartReport>();

      checks.push(check);

      return check.promise;
    }),
  ]);

  await ctx.advance(2000);
  await ctx.advance(28_000);
  await ctx.advance(30_000);
  await ctx.advance(30_000);
  await ctx.advance(30_000);

  const whileSlow = { started: checks.length, parts: health.readReport().parts };

  checks[0]?.resolve({ isReady: true });

  await ctx.advance(30_000);

  checks[1]?.resolve({ isReady: true });

  await waitForQuiet();

  expect({ whileSlow, started: checks.length, after: health.readReport() }).toStrictEqual({
    whileSlow: {
      started: 1,
      parts: [{ part: 'pump', isReady: false, reason: 'the check took longer than 2000 ms' }],
    },
    started: 2,
    after: { status: 'ready', parts: [{ part: 'pump', isReady: true }] },
  });
});

test('it reports a check that throws as unready with the error name alone', async () => {
  const ctx = setupTest();

  const health = await ctx.start([
    ctx.buildCheck('pump', () => Promise.reject(new TypeError('no answer from shed.example'))),
  ]);

  expect(health.readReport().parts).toStrictEqual([
    { part: 'pump', isReady: false, reason: 'the check failed: TypeError' },
  ]);
});

test('it answers with the last report while a later check runs', async () => {
  const ctx = setupTest();

  const answers = [
    Promise.resolve<PartReport>({ isReady: true }),
    Promise.withResolvers<never>().promise,
  ];

  const health = await ctx.start([
    ctx.buildCheck('pump', () => answers.shift() ?? Promise.resolve<PartReport>({ isReady: true })),
  ]);

  await ctx.advance(30_000);

  expect({ left: answers.length, report: health.readReport() }).toStrictEqual({
    left: 0,
    report: { status: 'ready', parts: [{ part: 'pump', isReady: true }] },
  });
});

test('it checks each part at its own interval, and one that names none every 30 seconds', async () => {
  const ctx = setupTest();
  const checked: string[] = [];

  const record = (part: string) => () => {
    checked.push(part);

    return Promise.resolve<PartReport>({ isReady: true });
  };

  await ctx.start([
    ctx.buildCheck('pump', record('pump'), { everyMs: 20_000 }),
    ctx.buildCheck('gate', record('gate')),
  ]);

  await ctx.advance(20_000);
  await ctx.advance(10_000);

  expect(checked).toStrictEqual(['pump', 'gate', 'pump', 'gate']);
});

test('it goes on checking while everything is paused', async () => {
  const ctx = setupTest();
  const answers: PartReport[] = [{ isReady: true }, ctx.buildBroken('the pump is dry')];

  const health = await ctx.start([
    ctx.buildCheck('pump', () => Promise.resolve(answers.shift() ?? { isReady: true })),
  ]);

  const paused = await health.you.act('kernel.pause', {});

  await ctx.advance(30_000);

  expect({ paused: paused.kind, status: health.status.readStatus() }).toStrictEqual({
    paused: 'done',
    status: 'degraded',
  });
});

test('it logs a part when it breaks, again when its reason changes, and once when it recovers', async () => {
  const ctx = setupTest();

  const answers: PartReport[] = [
    { isReady: true },
    ctx.buildBroken('the pump is dry'),
    ctx.buildBroken('the pump is dry'),
    ctx.buildBroken('the pump is off'),
    { isReady: true },
    { isReady: true },
  ];

  await ctx.start([
    ctx.buildCheck('pump', () => Promise.resolve(answers.shift() ?? { isReady: true })),
  ]);

  await ctx.advance(30_000);
  await ctx.advance(30_000);
  await ctx.advance(30_000);
  await ctx.advance(30_000);
  await ctx.advance(30_000);

  expect(ctx.logged).toStrictEqual([
    ['health.part_unready', { feature: 'health', part: 'pump', reason: 'the pump is dry' }, 'warn'],
    ['health.part_unready', { feature: 'health', part: 'pump', reason: 'the pump is off' }, 'warn'],
    ['health.part_ready', { feature: 'health', part: 'pump' }, 'info'],
  ]);
});

test('it logs no part as broken when nixie stops in the middle of its check', async () => {
  const ctx = setupTest();

  const health = await ctx.start([
    ctx.buildCheck(
      'pump',
      (signal) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => {
            reject(new Error('the check was cut off'));
          });
        }),
    ),
  ]);

  const report = await health.stop();

  expect({ report, logged: ctx.logged }).toStrictEqual({
    report: { abandoned: [], errors: [] },
    logged: [],
  });
});

test('it gives you each part with its reason or its note', async () => {
  const ctx = setupTest();

  const health = await ctx.start([
    ctx.buildCheck('gate', () =>
      Promise.resolve({ isReady: true, note: 'the gate is locked open' }),
    ),
    ctx.buildCheck('pump', () => Promise.resolve(ctx.buildBroken('the pump is dry'))),
  ]);

  const read = await health.you.act('health.read', {});

  expect(read).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    sources: [],
    value: {
      status: 'degraded',
      parts: [
        { part: 'gate', isReady: true, note: 'the gate is locked open' },
        { part: 'pump', isReady: false, reason: 'the pump is dry' },
      ],
      issues: [],
    },
  });
});

test('it refuses two checks that name one part', () => {
  const ctx = setupTest();

  const checks = [
    ctx.buildCheck('pump', () => Promise.resolve({ isReady: true })),
    ctx.buildCheck('pump', () => Promise.resolve({ isReady: true })),
  ];

  expect(() => createHealth({ checks, clock: ctx.clock })).toThrow(
    'two health checks name one part',
  );
});
