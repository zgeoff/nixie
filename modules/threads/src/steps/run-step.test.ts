import { expect, test } from 'bun:test';
import { PlaceRefusedError, createKernelPorts, defineFeature } from '@heynixie/kernel';
import type { Ruling } from '@heynixie/kernel';
import { createTestPassNetwork, startTestHost, waitForQuiet } from '@heynixie/kernel/test-utils';
import type { ThreadWorker } from '../service/types.ts';
import { buildBench, buildYard, waitForAbort } from '../test-utils/index.ts';
import type { BenchOptions } from '../test-utils/index.ts';
import { threads } from '../threads.ts';

async function setupTest() {
  const kernelPorts = createKernelPorts();
  const net = createTestPassNetwork();
  const rules: { kind: Ruling['kind'] } = { kind: 'allow' };
  const seen: string[] = [];
  const logged: unknown[] = [];
  const binding: { worker: ThreadWorker } = { worker: { kind: 'active', actorID: 'assistant' } };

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

  // The signal of each dig, which goes on until it is called off.
  const digs: AbortSignal[] = [];

  const yard = buildYard({
    dig: async (_bed, signal) => {
      digs.push(signal);

      await waitForAbort(signal);

      return 'half dug';
    },
    fetch: () => Promise.resolve(''),
    plant: () => {},
  });

  const service = threads.create({
    capability: kernelPorts.capability,
    worker: () => Promise.resolve(binding.worker),
    isUserMessage: (id) => id === 'user',
    operationsFor: () => ['yard.dig', 'yard.fetch', 'yard.plant'],
    isKindNamed: () => true,
    wakeLimit: { times: 4 },
  });

  const testHost = await startTestHost({
    ports: kernelPorts,
    log: (event, fields, level) => {
      logged.push({ event, fields, level });
    },
    features: [bench.feature, post, yard],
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
    logged,
    script,
    binding,
    digs,

    // Opens a socket in the step and keeps the step going until it is over.
    holdSocket: () => {
      script.runStep = async (step) => {
        const unread = await step.unread();

        await step.commit((tx) => tx.take(unread));
        await step.network.connect('wss://speech.example/live');

        await waitForAbort(step.stopped);
      };
    },

    ring: (key: string) =>
      testHost.write(post, (tx) =>
        kit.uses.messages.deliver(tx.wired, 'call', 'text', {
          key,
          value: { text: key },

          wake: true,
        }),
      ),

    ringAsUser: (key: string) =>
      testHost.write(post, (tx) =>
        kit.uses.messages.deliver(tx.wired, 'call', 'text', {
          key,
          value: { text: key },

          wake: true,
          from: { action: { id: 'action-1', actor: { id: 'user', label: 'User' }, cause: [] } },
        }),
      ),

    // Opens a thread with a message that wakes nobody.
    openQuiet: async (key: string) => {
      await testHost.write(bench.feature, (tx) =>
        bench.work.open(tx.wired, { id: 'call', cause: [{ type: 'bench.job', id: 'job-1' }] }),
      );

      await testHost.write(post, (tx) =>
        kit.uses.messages.deliver(tx.wired, 'call', 'text', {
          key,
          value: { text: key },

          wake: false,
        }),
      );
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

          wake: true,
        }),
      );

      await waitForQuiet();
    },

    // Begins a run of the thread that may dig once.
    lookAgain: () => testHost.write(bench.feature, (tx) => bench.work.lookAgain(tx.wired, 'call')),
    reschedule: () =>
      testHost.write(bench.feature, (tx) => bench.work.reschedule(tx.wired, 'call')),
    stopJob: () =>
      testHost.write(bench.feature, (tx) => tx.stopCause({ type: 'bench.job', id: 'job-1' })),
  };
}

test('it holds an inbox when a later resolution names a different worker', async () => {
  const ctx = await setupTest();

  const actors: string[] = [];

  ctx.script.runStep = async (step) => {
    const unread = await step.unread();

    await step.commit((tx) => tx.take(unread));

    actors.push(step.capability.actor.id);
  };

  await ctx.call();

  ctx.binding.worker = { kind: 'active', actorID: 'user' };

  await ctx.ring('Second delivery');

  await waitForQuiet();

  expect(actors).toStrictEqual(['assistant']);
});

test('it uses the resolved actor, tool reach and limits for a bound inbox', async () => {
  const ctx = await setupTest();

  ctx.binding.worker = {
    kind: 'active',
    actorID: 'user',
    subject: { type: 'bench.job', id: 'member' },
    grant: { type: 'bench.job', id: 'grant' },
    operations: ['yard.fetch'],
    onlyUses: [{ type: 'yard.seed', in: ['peas'] }],
  };

  const read = Promise.withResolvers<unknown>();

  ctx.script.runStep = async (step) => {
    const unread = await step.unread();

    await step.commit((tx) => tx.take(unread));

    read.resolve({
      actor: step.capability.actor.id,
      fetch: step.capability.findListing('yard.fetch')?.operation,
      plant: step.capability.findListing('yard.plant'),
      onlyUses: step.capability.onlyUses,
      cause: step.capability.cause,
    });
  };

  await ctx.openQuiet('Check the greenhouse.');
  await ctx.ring('Is the door unlocked?');

  const resolved = await read.promise;

  expect(resolved).toStrictEqual({
    actor: 'user',
    fetch: 'yard.fetch',
    plant: null,
    onlyUses: [{ type: 'yard.seed', in: ['peas'] }],
    cause: [
      { type: 'bench.job', id: 'member' },
      { type: 'threads.thread', id: 'call' },
      { type: 'bench.job', id: 'job-1' },
      { type: 'bench.job', id: 'grant' },
    ],
  });
});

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

test('it starts no step for a message behind a full turn until its time, and wakes for it once the turn ends', async () => {
  const ctx = await setupTest();

  const steps: string[] = [];

  ctx.script.runStep = async (step) => {
    const unread = await step.unread();

    steps.push(
      `${String(ctx.clock.now())}: ${unread.map((message) => JSON.stringify(message.value)).join(', ')}`,
    );

    if (steps.length === 1) {
      await step.commit((tx) => tx.take(unread));
    }

    if (steps.length === 3) {
      await step.commit((tx) => tx.take(unread));
    }

    return steps.length === 1
      ? { nextAtMs: ctx.clock.now() + 60_000, isTurnOpen: true, isTurnFull: true }
      : undefined;
  };

  await ctx.call();
  await ctx.ring('again');

  await waitForQuiet();

  const waiting = [...steps];

  ctx.clock.advance(60_000);

  await waitForQuiet();

  expect({ waiting, steps }).toStrictEqual({
    waiting: ['0: {"text":"ring"}'],
    steps: ['0: {"text":"ring"}', '60000: {"text":"again"}', '60000: {"text":"again"}'],
  });
});

test('it stops the work of an action whose caller calls it off, and answers the step', async () => {
  const ctx = await setupTest();

  const off = new AbortController();

  const results: string[] = [];

  ctx.script.runStep = async (step) => {
    const unread = await step.unread();

    await step.commit((tx) => tx.take(unread));

    const result = await step.act(
      'call-1',
      'yard.dig',
      { bed: 'north' },
      {
        signal: off.signal,
        onStarted: (id) => {
          results.push(id);
        },
      },
    );

    results.push(result.kind);
  };

  await ctx.call();

  off.abort();

  await waitForQuiet();

  expect({ results, digs: ctx.digs.map((signal) => signal.aborted) }).toStrictEqual({
    results: [expect.toBeString(), 'stopped'],
    digs: [true],
  });
});

test("it tries a full turn again at once for the user's message, and waits again when it is still full", async () => {
  const ctx = await setupTest();

  const steps: number[] = [];

  ctx.script.runStep = async (step) => {
    const unread = await step.unread();

    steps.push(unread.length);

    if (steps.length === 1) {
      await step.commit((tx) => tx.take(unread));
    }

    return { nextAtMs: ctx.clock.now() + 60_000, isTurnOpen: true, isTurnFull: true };
  };

  await ctx.call();
  await ctx.ring('again');

  await waitForQuiet();

  const before = steps.length;

  await ctx.ringAsUser('now');

  await waitForQuiet();

  expect({ before, steps }).toStrictEqual({ before: 1, steps: [1, 2] });
});

test("it steps at once for the user's message that came as the step of a full turn ended", async () => {
  const ctx = await setupTest();

  const steps: number[] = [];

  ctx.script.runStep = async (step) => {
    const unread = await step.unread();

    steps.push(unread.length);

    if (steps.length === 1) {
      await step.commit((tx) => tx.take(unread));
      await ctx.ringAsUser('now');
    }

    return { nextAtMs: ctx.clock.now() + 60_000, isTurnOpen: true, isTurnFull: true };
  };

  await ctx.call();

  expect(steps).toStrictEqual([1, 1]);
});

test('it steps again for a waking message that a step left behind one that wakes nobody', async () => {
  const ctx = await setupTest();

  const steps: string[] = [];

  ctx.script.runStep = async (step) => {
    const [oldest] = await step.unread();

    steps.push(JSON.stringify(oldest?.value));

    const messages = oldest === undefined ? [] : [oldest];

    await step.commit((tx) => tx.take(messages));
  };

  await ctx.openQuiet('by the way');
  await ctx.ring('ring');

  await waitForQuiet();

  expect(steps).toStrictEqual(['{"text":"by the way"}', '{"text":"ring"}']);
});

test('it steps again at once when a step finished an earlier turn, left a waking message and asked for a time that is due', async () => {
  const ctx = await setupTest();

  const steps: number[] = [];

  ctx.script.runStep = async (step) => {
    const unread = await step.unread();

    steps.push(unread.length);

    if (steps.length !== 2) {
      await step.commit((tx) => tx.take(unread));
    }

    if (steps.length === 1) {
      return { nextAtMs: ctx.clock.now() + 60_000, isTurnOpen: true, isTurnFull: true };
    }

    return steps.length === 2 ? { nextAtMs: ctx.clock.now() } : undefined;
  };

  await ctx.call();
  await ctx.ring('again');

  ctx.clock.advance(60_000);

  await waitForQuiet();

  expect(steps).toStrictEqual([1, 1, 1]);
});

test('it says that an action may have gone out only when it was asked for before a restore, never began here and may reach outside', async () => {
  const ctx = await setupTest();

  const found: boolean[][] = [];

  ctx.script.runStep = async (step) => {
    const unread = await step.unread();

    const askedSeq = await step.commit(async (tx) => {
      await tx.take(unread);

      return tx.readHeadSeq();
    });

    await step.act('began', 'yard.fetch', { page: 'seeds' });

    const isLostBefore = await step.mayHaveActed('new', 'yard.fetch', askedSeq);

    await ctx.writeRestored({ copyID: 'copy-1', takenAtMs: 0 });

    const laterSeq = await step.commit((tx) => tx.readHeadSeq());

    const after = await Promise.all([
      step.mayHaveActed('new', 'yard.fetch', askedSeq),
      step.mayHaveActed('new', 'yard.dig', askedSeq),
      step.mayHaveActed('new', 'yard.plant', askedSeq),
      step.mayHaveActed('began', 'yard.fetch', askedSeq),
      step.mayHaveActed('new', 'yard.fetch', laterSeq),
    ]);

    found.push([isLostBefore], after);
  };

  await ctx.call();

  // A send, a prepare, a change inside the store, one that began, and one asked for after the restore.
  expect(found).toStrictEqual([[false], [true, true, false, false, false]]);
});

test('it steps a thread that waits for nothing once it is rescheduled, which a look again leaves alone', async () => {
  const ctx = await setupTest();

  let stepCount = 0;

  ctx.script.runStep = () => {
    stepCount += 1;

    return Promise.resolve();
  };

  await ctx.openQuiet('ring');

  await waitForQuiet();

  await ctx.lookAgain();

  await waitForQuiet();

  const afterLook = stepCount;

  await ctx.reschedule();

  await waitForQuiet();

  expect({ afterLook, afterReschedule: stepCount }).toStrictEqual({
    afterLook: 0,
    afterReschedule: 1,
  });
});

test('it steps once more a thread that is rescheduled while its step runs', async () => {
  const ctx = await setupTest();

  let stepCount = 0;

  ctx.script.runStep = async (step) => {
    stepCount += 1;

    const unread = await step.unread();

    await step.commit((tx) => tx.take(unread));

    if (stepCount === 1) {
      await ctx.reschedule();
    }
  };

  await ctx.call();

  await waitForQuiet();

  expect(stepCount).toBe(2);
});

test('it never assigns queued messages to a replacement worker before the first step', async () => {
  const ctx = await setupTest();

  const messages: string[] = [];

  ctx.script.runStep = async (step) => {
    const unread = await step.unread();

    messages.push(step.capability.actor.id);

    await step.commit((tx) => tx.take(unread));
  };

  await ctx.openQuiet('First delivery');

  ctx.binding.worker = { kind: 'active', actorID: 'user' };

  await ctx.ring('Wake up');

  await waitForQuiet();

  expect(messages).toStrictEqual([]);

  expect(ctx.logged).toContainEqual({
    event: 'threads.worker_unbound',
    fields: expect.objectContaining({ threadID: 'call', reason: 'inconsistent-binding' }),
    level: 'warn',
  });
});
