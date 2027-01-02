import { expect, test } from 'bun:test';
import type { Clock, HealthCheck, PartReport } from '@heynixie/kernel';
import { manualClock } from '@heynixie/kernel/test-utils';
import { startTestDistribution } from '@heynixie/test-distribution';
import { createHealth } from '../create-health.ts';
import type { HealthOptions, PartCheck } from '../types.ts';

function setupTest() {
  const startMs = Date.parse('2031-03-02T09:00:00Z');

  // The host makes its clock, and the health that reads it is built first.
  const running: { clock: Clock } = { clock: manualClock(startMs) };

  const clock: Clock = {
    now: () => running.clock.now(),
    sleep: (durationMs, signal) => running.clock.sleep(durationMs, signal),
  };

  // What the check of the pump reports, which a test changes.
  const pump: { report: PartReport } = { report: { isReady: true } };

  const check: HealthCheck = {
    part: 'pump',
    weight: 'advice',
    everyMs: 60_000,
    check: () => Promise.resolve(pump.report),
  };

  return {
    pump,
    buildBroken: (needsUser: boolean, text = 'The pump is dry.'): PartReport => ({
      isReady: false,
      issues: [{ key: 'main', text, needsUser }],
    }),
    start: async (
      options: Partial<Omit<HealthOptions, 'clock'>> = {},
      checked: Partial<Pick<PartCheck, 'hasLooked'>> = {},
    ) => {
      // The waiting source of the health that runs now, which a restart builds again.
      const built: { health: ReturnType<typeof createHealth> | null } = { health: null };

      const distribution = await startTestDistribution(
        () => {
          const health = createHealth({ checks: [{ ...check, ...checked }], ...options, clock });

          built.health = health;

          return { features: [health.feature] };
        },
        { startsAt: startMs },
      );

      running.clock = distribution.kernel.clock;

      // A minute at a time, so each round of checks comes.
      const pass = async (minutes: number): Promise<void> => {
        for (let passed = 0; passed < minutes; passed += 1) {
          await distribution.advanceTo(running.clock.now() + 60_000);
        }
      };

      return {
        ...distribution,
        pass,
        readIssues: async () => {
          const report = await distribution.owner.act('health.read', {});

          return report.issues;
        },
        readWaiting: () =>
          distribution.kernel.host.readPorts((wired) => {
            if (built.health === null) {
              throw new Error('health is not built');
            }

            return built.health.waiting.read(wired);
          }),
      };
    },
  };
}

test('it shows an issue that only you can fix at once, until its check no longer reports it', async () => {
  const ctx = setupTest();

  const health = await ctx.start({ pages: { pump: '/pump' } });

  ctx.pump.report = ctx.buildBroken(true);

  await health.pass(1);

  const opened = await health.readIssues();

  ctx.pump.report = { isReady: true };

  await health.pass(1);

  expect({ opened, closed: await health.readIssues() }).toStrictEqual({
    opened: [
      {
        issueID: expect.any(String),
        part: 'pump',
        text: 'The pump is dry.',
        page: '/pump',
        openedAtMs: expect.any(Number),
      },
    ],
    closed: [],
  });
});

test('it shows nothing of what fails for less than 10 minutes', async () => {
  const ctx = setupTest();

  const health = await ctx.start();

  ctx.pump.report = ctx.buildBroken(false);

  await health.pass(9);

  const early = await health.readIssues();

  ctx.pump.report = { isReady: true };

  await health.pass(3);

  expect({ early, late: await health.readIssues() }).toStrictEqual({ early: [], late: [] });
});

test('it counts the 10 minutes again once a check with no first look ended yet finds it ready', async () => {
  const ctx = setupTest();

  const health = await ctx.start({}, { hasLooked: () => false });

  ctx.pump.report = ctx.buildBroken(false);

  await health.pass(1);

  ctx.pump.report = { isReady: true };

  await health.pass(4);

  ctx.pump.report = ctx.buildBroken(false);

  await health.pass(6);

  const read = await health.readIssues();

  expect(read).toStrictEqual([]);
});

test('it opens an issue for what a later try may mend once it has failed for 10 minutes', async () => {
  const ctx = setupTest();

  const health = await ctx.start();

  ctx.pump.report = ctx.buildBroken(false);

  await health.pass(11);

  const read = await health.readIssues();

  expect(read).toMatchObject([{ text: 'The pump is dry.', page: '/health' }]);
});

test('it keeps an issue that only you can fix over a restart, as the same one', async () => {
  const ctx = setupTest();

  const health = await ctx.start();

  ctx.pump.report = ctx.buildBroken(true);

  await health.pass(1);

  const before = await health.readIssues();

  await health.restart();
  await health.pass(2);

  const read = await health.readIssues();

  expect(read).toStrictEqual(before);
});

test('it lists each open issue as waiting for you, at the alert level, with the page it opens', async () => {
  const ctx = setupTest();

  const health = await ctx.start({ pages: { pump: '/pump' } });

  ctx.pump.report = ctx.buildBroken(true);

  await health.pass(1);

  const read = await health.readWaiting();

  expect(read).toStrictEqual({
    items: [
      {
        subject: { type: 'health.issue', id: expect.any(String) },
        sinceMs: expect.any(Number),
        level: 'alert',
        text: 'The pump is dry.',
        page: '/pump',
      },
    ],
    nextAtMs: null,
  });
});

test('it marks what waits as reworded once its text changes, and for no other change', async () => {
  const ctx = setupTest();

  const health = await ctx.start();

  ctx.pump.report = ctx.buildBroken(false);

  await health.pass(11);

  ctx.pump.report = ctx.buildBroken(true);

  await health.pass(1);

  const escalated = await health.readWaiting();

  ctx.pump.report = ctx.buildBroken(true, 'The pump is cracked.');

  await health.pass(1);

  const reworded = await health.readWaiting();

  const item = {
    subject: { type: 'health.issue', id: expect.any(String) },
    sinceMs: expect.any(Number),
    level: 'alert' as const,
    page: '/health',
  };

  expect([escalated.items, reworded.items]).toStrictEqual([
    [{ ...item, text: 'The pump is dry.' }],
    [{ ...item, text: 'The pump is cracked.', rewordedAtMs: expect.any(Number) }],
  ]);
});

test('it opens the page of the thread that an issue is about', async () => {
  const ctx = setupTest();

  const health = await ctx.start({
    readThreadLink: (_wired, threadID) => Promise.resolve(`/threads/${threadID}`),
  });

  ctx.pump.report = {
    isReady: false,
    issues: [{ key: 'talk', text: 'A turn stopped.', needsUser: true, threadID: 'talk' }],
  };

  await health.pass(1);

  const read = await health.readIssues();

  expect(read).toMatchObject([{ page: '/threads/talk' }]);
});

test('it sends a thread no message about an issue when it waits for none', async () => {
  const ctx = setupTest();

  const health = await ctx.start();

  ctx.pump.report = ctx.buildBroken(true);

  await health.pass(1);

  const read = await health.readMessages();

  expect(read).toStrictEqual([]);
});
