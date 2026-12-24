import { expect, test } from 'bun:test';
import type { Actor } from '@heynixie/kernel';
import { startTestHost, waitForQuiet } from '@heynixie/kernel/test-utils';
import { buildBench, buildDesk } from '../test-utils/index.ts';
import type { BenchScope } from '../test-utils/index.ts';
import { threads } from '../threads.ts';
import type { Message, Step, StepEnd } from '../types.ts';

type RunBenchStep = (step: Step<BenchScope>, unread: readonly Message[]) => Promise<StepEnd | void>;

// A bench whose threads go on in a pause for the user alone, as a conversation does. Each step takes what
// came, then ends as the script says.
async function setupTest() {
  const user: Actor = { id: 'user', label: 'User' };
  const assistant: Actor = { id: 'assistant', label: 'Assistant' };
  const steps: string[][] = [];

  const script: { runStep: RunBenchStep; batchLimit: number } = {
    runStep: () => Promise.resolve(),
    batchLimit: 100,
  };

  const createParts = () => {
    const desk = buildDesk({ model: () => Promise.resolve({ text: '' }) });

    const bench = buildBench({
      runsWhileHeld: 'user',
      runStep: async (step) => {
        const read = await step.unread();

        const unread = read.slice(0, script.batchLimit);

        steps.push(unread.map((message) => JSON.stringify(message.value)));

        await step.commit((tx) => tx.take(unread));

        return script.runStep(step, unread);
      },
    });

    const service = threads.create({
      actorID: assistant.id,
      userID: user.id,
      operationsFor: () => [],
      isKindNamed: () => true,
      wakeLimit: { times: 4, tells: 'chat' },
    });

    return { desk, bench, service };
  };

  const first = createParts();

  const host = await startTestHost({
    features: [first.desk.feature, first.bench.feature],
    services: [first.service],
    actors: [user, assistant],
    workers: 'running',
  });

  const running = { host, parts: first };

  await host.write(first.bench.feature, (tx) =>
    first.bench.work.open(tx.wired, { id: 'chat', cause: [{ type: 'bench.job', id: 'chat' }] }),
  );

  return {
    script,
    clock: host.clock,

    // How many messages each step read, and what they say.
    readSteps: () =>
      steps.map((step) =>
        step.map((value) => value.replace(/^.*"text":"(?<text>[^"]*)".*$/u, '$<text>')),
      ),
    settle: async () => {
      await waitForQuiet();
      await waitForQuiet();
    },
    say: (words: string) =>
      running.host.capability().actByName('desk.post', { threadID: 'chat', words }),
    mail: (words: string) =>
      running.host.write(running.parts.desk.feature, (tx) =>
        running.parts.desk.messages.deliver(tx.wired, 'chat', 'text', {
          key: words,
          value: { text: words },
          copies: [],
          wake: true,
        }),
      ),
    pause: () => running.host.capability().actByName('kernel.pause', {}),
    resume: () => running.host.capability().actByName('kernel.resume', {}),
    holdJob: () =>
      running.host.write(running.parts.bench.feature, (tx) =>
        tx.hold({ type: 'bench.job', id: 'chat' }, 'limit'),
      ),
    interrupt: () =>
      running.host.write(running.parts.bench.feature, (tx) =>
        running.parts.bench.work.interrupt(tx.wired, 'chat'),
      ),
    crash: async () => {
      const parts = createParts();

      const crashed = running.host.crash(
        [parts.desk.feature, parts.bench.feature],
        [parts.service],
      );

      running.parts = parts;

      running.host = await crashed;
    },
  };
}

test('it goes on with a retry of the turn of the user in a pause while a mail waits', async () => {
  const ctx = await setupTest();

  await ctx.pause();

  ctx.script.runStep = () => {
    ctx.script.runStep = () => Promise.resolve();

    return Promise.resolve({ nextAtMs: ctx.clock.now() + 60_000, isTurnOpen: true });
  };

  await ctx.say('When do I sow peas?');
  await ctx.settle();
  await ctx.mail('The seeds shipped.');
  await ctx.settle();

  const before = ctx.readSteps();

  ctx.clock.advance(60_000);

  await ctx.settle();
  await ctx.mail('The seeds arrived.');
  await ctx.settle();

  const during = ctx.readSteps();

  await ctx.resume();
  await ctx.settle();

  expect({ before, during, after: ctx.readSteps() }).toStrictEqual({
    before: [['When do I sow peas?']],

    // The retry reads all that came, whoever sent it.
    during: [['When do I sow peas?'], ['The seeds shipped.']],
    after: [['When do I sow peas?'], ['The seeds shipped.'], ['The seeds arrived.']],
  });
});

test('it starts no step for a mail in a pause, and one for a message of the user that reads both', async () => {
  const ctx = await setupTest();

  await ctx.pause();
  await ctx.mail('The seeds shipped.');
  await ctx.settle();

  const before = ctx.readSteps();

  await ctx.say('When do I sow peas?');
  await ctx.settle();

  expect({ before, after: ctx.readSteps() }).toStrictEqual({
    before: [],
    after: [['The seeds shipped.', 'When do I sow peas?']],
  });
});

test('it starts no step in a pause at a time that belongs to no open turn, until the resume', async () => {
  const ctx = await setupTest();

  ctx.script.runStep = () => {
    ctx.script.runStep = () => Promise.resolve();

    return Promise.resolve({ nextAtMs: ctx.clock.now() + 60_000 });
  };

  await ctx.say('Good night.');
  await ctx.settle();
  await ctx.pause();

  ctx.clock.advance(60_000);

  await ctx.settle();

  const paused = ctx.readSteps();

  await ctx.resume();
  await ctx.settle();

  expect({ paused, resumed: ctx.readSteps() }).toStrictEqual({
    paused: [['Good night.']],
    resumed: [['Good night.'], []],
  });
});

test('it holds the retry of a turn that only a mail opened until the resume', async () => {
  const ctx = await setupTest();

  ctx.script.runStep = () => {
    ctx.script.runStep = () => Promise.resolve();

    return Promise.resolve({ nextAtMs: ctx.clock.now() + 60_000, isTurnOpen: true });
  };

  await ctx.mail('The seeds shipped.');
  await ctx.settle();
  await ctx.pause();

  ctx.clock.advance(60_000);

  await ctx.settle();

  const paused = ctx.readSteps();

  await ctx.resume();
  await ctx.settle();

  expect({ paused, resumed: ctx.readSteps() }).toStrictEqual({
    paused: [['The seeds shipped.']],
    resumed: [['The seeds shipped.'], []],
  });
});

test('it goes on in a pause with a step of the turn of the user that a crash cut', async () => {
  const ctx = await setupTest();

  const reached = Promise.withResolvers<void>();

  await ctx.pause();

  ctx.script.runStep = () => {
    ctx.script.runStep = () => Promise.resolve();

    reached.resolve();

    return Promise.withResolvers<void>().promise;
  };

  await ctx.say('When do I sow peas?');

  await reached.promise;

  await ctx.mail('The seeds shipped.');
  await ctx.crash();
  await ctx.settle();
  await ctx.mail('The seeds arrived.');
  await ctx.settle();

  expect(ctx.readSteps()).toStrictEqual([['When do I sow peas?'], ['The seeds shipped.']]);
});

test('it steps at once in a pause for an interrupt of the turn of the user that waits to retry', async () => {
  const ctx = await setupTest();

  ctx.script.runStep = () => {
    ctx.script.runStep = () => Promise.resolve();

    return Promise.resolve({ nextAtMs: ctx.clock.now() + 60_000, isTurnOpen: true });
  };

  await ctx.say('When do I sow peas?');
  await ctx.settle();
  await ctx.pause();
  await ctx.interrupt();
  await ctx.settle();

  expect(ctx.readSteps()).toStrictEqual([['When do I sow peas?'], []]);
});

test('it starts no step in a pause for a message of the user when the cause of the thread is held too', async () => {
  const ctx = await setupTest();

  await ctx.pause();
  await ctx.holdJob();
  await ctx.say('When do I sow peas?');
  await ctx.settle();

  expect(ctx.readSteps()).toStrictEqual([]);
});

test('it goes on in a pause with a full turn that a mail opened once a message of the user waits behind it', async () => {
  const ctx = await setupTest();

  const waitFull = () =>
    ({ nextAtMs: ctx.clock.now() + 60_000, isTurnOpen: true, isTurnFull: true }) as const;

  ctx.script.runStep = () => {
    ctx.script.batchLimit = 0;

    // The user's message brings a try at once, which leaves the turn full.
    ctx.script.runStep = () => {
      ctx.script.runStep = () => {
        ctx.script.batchLimit = 100;
        ctx.script.runStep = () => Promise.resolve();

        return Promise.resolve();
      };

      return Promise.resolve(waitFull());
    };

    return Promise.resolve(waitFull());
  };

  await ctx.mail('The seeds shipped.');
  await ctx.settle();
  await ctx.pause();
  await ctx.say('When do I sow peas?');
  await ctx.settle();

  const waiting = ctx.readSteps();

  ctx.clock.advance(60_000);

  await ctx.settle();

  expect({ waiting, after: ctx.readSteps() }).toStrictEqual({
    waiting: [['The seeds shipped.'], []],
    after: [['The seeds shipped.'], [], [], ['When do I sow peas?']],
  });
});

test('it tells a step that starts in no pause that every message may open a turn', async () => {
  const ctx = await setupTest();

  const told: boolean[] = [];

  ctx.script.runStep = (step) => {
    told.push(step.isForUser);

    return Promise.resolve();
  };

  await ctx.say('When do I sow peas?');
  await ctx.settle();

  expect(told).toStrictEqual([false]);
});

test('it tells a step that starts in a pause that the thread is left to the user', async () => {
  const ctx = await setupTest();

  const told: boolean[] = [];

  ctx.script.runStep = (step) => {
    told.push(step.isForUser);

    return Promise.resolve();
  };

  await ctx.pause();
  await ctx.say('When do I sow peas?');
  await ctx.settle();

  expect(told).toStrictEqual([true]);
});
