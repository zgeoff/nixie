import { expect, onTestFinished, test } from 'bun:test';
import { createKernelPorts } from '@heynixie/kernel';
import type { Clock, PartReport } from '@heynixie/kernel';
import { manualClock, startTestHost, waitForQuiet } from '@heynixie/kernel/test-utils';
import { threads } from '@heynixie/threads';
import { buildChores } from '@heynixie/threads/test-utils';
import { timers } from '@heynixie/timers';
import { createHealth } from '../create-health.ts';

async function setupTest() {
  const startMs = Date.parse('2031-03-02T09:00:00Z');

  // The host makes its clock, and the health that reads it is built first.
  const running: { clock: Clock } = { clock: manualClock(startMs) };

  // What the check of the pump reports, which a test changes.
  const pump: { report: PartReport } = { report: { isReady: true } };

  // How many commits said that what is open changed.
  const said = { changes: 0 };

  const health = createHealth({
    onIssuesChanged: () => {
      said.changes += 1;

      return Promise.resolve();
    },
    checks: [
      {
        part: 'pump',
        weight: 'advice',
        everyMs: 60_000,
        check: () => Promise.resolve(pump.report),
      },
    ],
    clock: {
      now: () => running.clock.now(),
      sleep: (durationMs, signal) => running.clock.sleep(durationMs, signal),
    },
  });

  const chores = buildChores();
  const ports = createKernelPorts();

  const host = await startTestHost({
    ports,
    features: [health.feature, chores.feature],
    services: [
      timers.create(),
      threads.create({
        capability: ports.capability,
        worker: 'assistant',
        isUserMessage: (id) => id === 'owner',
        operationsFor: () => ['health.issue'],
        isKindNamed: () => true,
        wakeLimit: { times: 9 },
      }),
    ],
    actors: [
      { id: 'owner', label: 'Owner' },
      { id: 'assistant', label: 'The assistant' },
    ],
    startMs,
    workers: 'running',
  });

  running.clock = host.clock;

  onTestFinished(() => {
    pump.report = { isReady: true };
  });

  return {
    said,
    pump,
    pass: async (): Promise<void> => {
      host.clock.advance(60_000);

      await waitForQuiet();
    },

    // Opens a thread that waits for platform issues.
    wait: async (threadID: string) => {
      await host.write(chores.feature, (tx) =>
        chores.work.open(tx.wired, { id: threadID, cause: [] }),
      );

      return host.host
        .capability({ id: 'assistant', label: 'The assistant' }, ['threads.wait'], {
          cause: [{ type: 'threads.thread', id: threadID }],
        })
        .actByName('threads.wait', { when: { on: 'health.issue', match: {} } });
    },
    readHeard: async () => {
      const heard = await host.read(chores.feature, (tx) => chores.readHeard(tx));

      return heard.flat();
    },
  };
}

test('it tells each thread that waits for platform issues when one starts and when it clears', async () => {
  const ctx = await setupTest();
  const first = await ctx.wait('chores/first');
  const second = await ctx.wait('chores/second');

  ctx.pump.report = {
    isReady: false,
    issues: [{ key: 'main', text: 'The pump is dry.', needsUser: true }],
  };

  await ctx.pass();

  ctx.pump.report = { isReady: true };

  // A trigger leaves 15 minutes between two wakes of a thread.
  for (let passed = 0; passed < 16; passed += 1) {
    await ctx.pass();
  }

  const heard = await ctx.readHeard();

  expect({ set: [first.kind, second.kind], heard }).toStrictEqual({
    set: ['done', 'done'],
    heard: expect.toSatisfyAll((words: string) => words.includes('health.issue')),
  });

  expect({
    started: heard.filter((words) => words.includes('started')).length,
    cleared: heard.filter((words) => words.includes('cleared')).length,
  }).toStrictEqual({ started: 2, cleared: 2 });
});

test('it says that what is open changed once for each open, text change and close', async () => {
  const ctx = await setupTest();

  const counts: number[] = [];

  ctx.pump.report = {
    isReady: false,
    issues: [{ key: 'pump', text: 'The pump is dry.', needsUser: true }],
  };

  await ctx.pass();

  counts.push(ctx.said.changes);

  await ctx.pass();

  counts.push(ctx.said.changes);

  ctx.pump.report = {
    isReady: false,
    issues: [{ key: 'pump', text: 'The pump is stuck.', needsUser: true }],
  };

  await ctx.pass();

  counts.push(ctx.said.changes);

  ctx.pump.report = { isReady: true };

  await ctx.pass();

  counts.push(ctx.said.changes);

  expect(counts).toStrictEqual([1, 1, 2, 3]);
});
