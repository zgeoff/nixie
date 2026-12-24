import { expect, test } from 'bun:test';
import { PlaceRefusedError, defineFeature } from '@heynixie/kernel';
import type { Ruling } from '@heynixie/kernel';
import { createTestPassNetwork, startTestHost, waitForQuiet } from '@heynixie/kernel/test-utils';
import { buildBench, waitForAbort } from '../test-utils/index.ts';
import type { BenchOptions } from '../test-utils/index.ts';
import { threads } from '../threads.ts';

async function setupTest() {
  const net = createTestPassNetwork();
  const rules: { kind: Ruling['kind'] } = { kind: 'allow' };
  const seen: string[] = [];

  const script: { runStep: NonNullable<BenchOptions['runStep']> } = {
    runStep: () => Promise.resolve(),
  };

  const bench = buildBench({
    runsWhileHeld: true,
    reaches: () => [{ origin: 'https://speech.example' }],
    runStep: (step) => script.runStep(step),
  });

  const kit = defineFeature<object>()({
    name: 'post',
    subjects: {},
    migrations: [],
    uses: { messages: threads.messages.use({}) },
  });

  const post = kit.feature({ operations: {} });

  const service = threads.create({
    actorID: 'assistant',
    userID: 'user',
    operationsFor: () => [],
    isKindNamed: () => true,
    wakeLimit: { times: 4, tells: 'home' },
  });

  const testHost = await startTestHost({
    features: [bench.feature, post],
    services: [service],
    network: net.network,
    workers: 'running',
    actors: [
      { id: 'user', label: 'User' },
      { id: 'assistant', label: 'Assistant' },
    ],
    policy: (_wired, input) => {
      if (input.check.kind === 'reach') {
        seen.push(input.check.work);
      }

      return Promise.resolve({
        kind: input.check.kind === 'reach' ? rules.kind : 'allow',
        reason: { text: 'as the test says', credits: [] },
      });
    },
  });

  return {
    ...testHost,
    net,
    rules,
    seen,
    script,

    // Opens a socket in the step and keeps the step going until it is over.
    holdSocket: () => {
      script.runStep = async (step) => {
        const unread = await step.unread();

        await step.commit((tx) => tx.take(unread));
        await step.network.connect('wss://speech.example/live');

        await waitForAbort(step.stopped);
      };
    },

    // Opens a thread and wakes it, and returns once nothing moves.
    call: async () => {
      await testHost.write(bench.feature, (tx) =>
        bench.work.open(tx.wired, { id: 'call', cause: [{ type: 'bench.job', id: 'job-1' }] }),
      );

      await testHost.write(post, (tx) =>
        kit.uses.messages.deliver(tx.wired, 'call', 'text', {
          key: 'ring',
          value: { text: 'ring' },
          copies: [],
          wake: true,
        }),
      );

      await waitForQuiet();
    },
    lookAgain: () => testHost.write(bench.feature, (tx) => bench.work.lookAgain(tx.wired, 'call')),
    stopJob: () =>
      testHost.write(bench.feature, (tx) => tx.stopCause({ type: 'bench.job', id: 'job-1' })),
  };
}

test("it opens a step's network to the places that its runner names and the rules allow", async () => {
  const ctx = await setupTest();

  ctx.holdSocket();

  await ctx.call();

  expect({ asked: ctx.seen, open: ctx.net.sockets.map((socket) => socket.url) }).toStrictEqual({
    asked: ['bench.step', 'bench.step'],
    open: ['wss://speech.example/live'],
  });
});

test('it opens the network of a step that goes on while a restored store waits for the user', async () => {
  const ctx = await setupTest();

  ctx.holdSocket();

  await ctx.writeRestored({ copyID: 'copy-1', takenAtMs: 500 });
  await ctx.call();

  expect(ctx.net.sockets).toBeArrayOfSize(1);
});

test("it keeps a step's socket open through a pause of nixie", async () => {
  const ctx = await setupTest();

  ctx.holdSocket();

  await ctx.call();
  await ctx.capability().actByName('kernel.pause', {});

  ctx.clock.advance(120_000);

  await waitForQuiet();

  expect(ctx.net.sockets.map((socket) => socket.over.aborted)).toStrictEqual([false]);
});

test("it closes a step's socket within a minute of a deny", async () => {
  const ctx = await setupTest();

  ctx.holdSocket();

  await ctx.call();

  ctx.rules.kind = 'deny';

  ctx.clock.advance(60_000);

  await waitForQuiet();

  expect(ctx.net.sockets[0]?.over.reason).toBeInstanceOf(PlaceRefusedError);
});

test("it closes a step's socket when the user stops its work", async () => {
  const ctx = await setupTest();

  ctx.holdSocket();

  await ctx.call();
  await ctx.stopJob();

  await waitForQuiet();

  expect(ctx.net.sockets[0]?.over.aborted).toBeTrue();
});

test("it closes a step's socket once the step has returned", async () => {
  const ctx = await setupTest();

  ctx.script.runStep = async (step) => {
    const unread = await step.unread();

    await step.commit((tx) => tx.take(unread));
    await step.network.connect('wss://speech.example/live');
  };

  await ctx.call();

  expect(ctx.net.sockets.map((socket) => socket.over.aborted)).toStrictEqual([true]);
});

test('it steps a thread at once that is asked to look again before its next time, and not one that waits for nothing', async () => {
  const ctx = await setupTest();

  const steps: number[] = [];

  ctx.script.runStep = async (step) => {
    const unread = await step.unread();

    await step.commit((tx) => tx.take(unread));

    steps.push(ctx.clock.now());

    return steps.length === 1 ? { nextAtMs: ctx.clock.now() + 60_000 } : undefined;
  };

  await ctx.call();

  ctx.clock.advance(1000);

  await waitForQuiet();

  const first = await ctx.lookAgain();

  await waitForQuiet();

  const second = await ctx.lookAgain();

  await waitForQuiet();

  expect({ heard: [first, second], steps }).toStrictEqual({
    heard: [true, true],
    steps: [0, 1000],
  });
});

test('it asks to be asked again when a step of the thread runs, which may have looked too early', async () => {
  const ctx = await setupTest();

  ctx.holdSocket();

  await ctx.call();

  const hasLooked = await ctx.lookAgain();

  expect(hasLooked).toBe(false);
});
