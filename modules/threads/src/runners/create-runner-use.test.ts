import { expect, test } from 'bun:test';
import { createKernelPorts } from '@heynixie/kernel';
import type { Actor } from '@heynixie/kernel';
import { startTestHost, waitForQuiet } from '@heynixie/kernel/test-utils';
import { buildBench, waitForAbort } from '../test-utils/index.ts';
import type { BenchScope } from '../test-utils/index.ts';
import { threads } from '../threads.ts';
import type { RunnerOptions, Step, StepEnd } from '../types.ts';

// A runner whose every turn lasts until the test ends it, as a model's request does.
async function setupTest(config: Partial<Pick<RunnerOptions<BenchScope>, 'slots' | 'userSlots'>>) {
  const kernelPorts = createKernelPorts();
  const user: Actor = { id: 'user', label: 'User' };
  const assistant: Actor = { id: 'assistant', label: 'Assistant' };

  // The thread of each step, in the order the steps began.
  const started: string[] = [];

  // How each thread's running step ends, once the test says.
  const running = new Map<string, PromiseWithResolvers<StepEnd | void>>();

  // Threads whose running step takes what is unread once more before it ends.
  const takingAgain = new Set<string>();

  const runTurn = async (step: Step<BenchScope>): Promise<StepEnd | void> => {
    const take = async () => {
      const unread = await step.unread();

      await step.commit((tx) => tx.take(unread));
    };

    await take();

    const turn = Promise.withResolvers<StepEnd | void>();

    running.set(step.thread.id, turn);
    started.push(step.thread.id);

    const end = await Promise.race([turn.promise, waitForAbort(step.stopped)]);

    if (takingAgain.delete(step.thread.id)) {
      await take();
    }

    return end;
  };

  const bench = buildBench({ ...config, runStep: runTurn });

  const service = threads.create({
    capability: kernelPorts.capability,
    worker: assistant.id,
    isUserMessage: (id) => id === user.id,
    operationsFor: () => [],
    isKindNamed: () => true,
    wakeLimit: { times: 4 },
  });

  const host = await startTestHost({
    ports: kernelPorts,
    features: [bench.feature],
    services: [service],
    actors: [user, assistant],
    workers: 'running',
    outbox: (wired, notice) => service.outbox(wired, notice),
  });

  let sent = 0;

  const deliver = async (threadID: string, from: 'user' | 'feature') => {
    sent += 1;

    const key = `message-${String(sent)}`;
    const action = { id: key, actor: user, cause: [] };

    await host.write(bench.feature, (tx) =>
      bench.messages.deliver(tx.wired, threadID, 'text', {
        key,
        value: { text: key },
        wake: true,
        ...(from === 'user' ? { from: { action } } : {}),
      }),
    );

    await waitForQuiet();
  };

  return {
    started,
    open: async (...ids: readonly string[]) => {
      for (const id of ids) {
        await host.write(bench.feature, (tx) => bench.work.open(tx.wired, { id, cause: [] }));
      }
    },
    say: (threadID: string) => deliver(threadID, 'user'),
    queue: (threadID: string) => deliver(threadID, 'feature'),

    // Ends the thread's running step: its turn is over, waits to try again in a second, or is over
    // and asks to look again in a second.
    end: async (threadID: string, how: 'over' | 'retries' | 'looks-again' = 'over') => {
      const later = { nextAtMs: host.clock.now() + 1000, isTurnOpen: how === 'retries' };
      const stepEnd = how === 'over' ? undefined : later;

      running.get(threadID)?.resolve(stepEnd);

      await waitForQuiet();
    },
    takeAgainAtEnd: (threadID: string) => takingAgain.add(threadID),
    advance: async () => {
      host.clock.advance(1000);

      await waitForQuiet();
    },
  };
}

test('it keeps a user message behind queued work on a runner with no slot kept for the user', async () => {
  const ctx = await setupTest({ slots: 1 });

  await ctx.open('digest', 'report', 'chat');
  await ctx.queue('digest');
  await ctx.queue('report');
  await ctx.say('chat');

  const whileBusy = [...ctx.started];

  await ctx.end('digest');

  expect({ whileBusy, after: ctx.started }).toStrictEqual({
    whileBusy: ['digest'],
    after: ['digest', 'report'],
  });
});

test('it steps a user message at once while every other slot is busy', async () => {
  const ctx = await setupTest({ slots: 1, userSlots: 1 });

  await ctx.open('digest', 'report', 'chat');
  await ctx.queue('digest');
  await ctx.queue('report');
  await ctx.say('chat');

  expect(ctx.started).toStrictEqual(['digest', 'chat']);
});

test('it gives a slot kept for the user to no queued work', async () => {
  const ctx = await setupTest({ slots: 1, userSlots: 1 });

  await ctx.open('digest', 'report', 'tidy');
  await ctx.queue('digest');
  await ctx.queue('report');
  await ctx.queue('tidy');

  expect(ctx.started).toStrictEqual(['digest']);
});

test('it takes user messages of several threads in turn, before any work queued ahead of them', async () => {
  const ctx = await setupTest({ slots: 1, userSlots: 1 });

  await ctx.open('digest', 'report', 'chat', 'garden');
  await ctx.queue('digest');
  await ctx.queue('report');
  await ctx.say('chat');
  await ctx.say('garden');
  await ctx.end('chat');
  await ctx.end('garden');

  const whileBusy = [...ctx.started];

  await ctx.end('digest');

  expect({ whileBusy, after: ctx.started }).toStrictEqual({
    whileBusy: ['digest', 'chat', 'garden'],
    after: ['digest', 'chat', 'garden', 'report'],
  });
});

test('it steps as many user messages at once as it keeps slots for the user', async () => {
  const ctx = await setupTest({ slots: 1, userSlots: 2 });

  await ctx.open('digest', 'chat', 'garden', 'shed');
  await ctx.queue('digest');
  await ctx.say('chat');
  await ctx.say('garden');
  await ctx.say('shed');

  expect(ctx.started).toStrictEqual(['digest', 'chat', 'garden']);
});

test('it runs independent work on the other slots as before', async () => {
  const ctx = await setupTest({ slots: 2, userSlots: 1 });

  await ctx.open('digest', 'report', 'tidy', 'chat');
  await ctx.queue('digest');
  await ctx.queue('report');
  await ctx.queue('tidy');
  await ctx.say('chat');
  await ctx.end('report');

  expect(ctx.started).toStrictEqual(['digest', 'report', 'chat', 'tidy']);
});

test('it goes on with a user turn that waited to try again while the other slots are busy', async () => {
  const ctx = await setupTest({ slots: 1, userSlots: 1 });

  await ctx.open('digest', 'chat');
  await ctx.queue('digest');
  await ctx.say('chat');
  await ctx.end('chat', 'retries');
  await ctx.advance();

  expect(ctx.started).toStrictEqual(['digest', 'chat', 'chat']);
});

test('it keeps a background turn that waited to try again out of a slot kept for the user', async () => {
  const ctx = await setupTest({ slots: 1, userSlots: 1 });

  await ctx.open('digest', 'report');
  await ctx.queue('report');
  await ctx.end('report', 'retries');
  await ctx.queue('digest');
  await ctx.advance();

  expect(ctx.started).toStrictEqual(['report', 'digest']);
});

test('it counts a turn that took a user message midway as a user turn', async () => {
  const ctx = await setupTest({ slots: 1, userSlots: 1 });

  await ctx.open('digest', 'report');
  await ctx.queue('report');

  // The user writes while the step runs, and the step takes the words before it ends.
  ctx.takeAgainAtEnd('report');

  await ctx.queue('digest');
  await ctx.say('report');
  await ctx.end('report', 'retries');
  await ctx.advance();

  expect(ctx.started).toStrictEqual(['report', 'digest', 'report']);
});

test('it forgets that a turn was the user’s once a later turn of the thread begins', async () => {
  const ctx = await setupTest({ slots: 1, userSlots: 1 });

  await ctx.open('digest', 'chat');
  await ctx.say('chat');
  await ctx.end('chat');
  await ctx.queue('chat');
  await ctx.end('chat', 'retries');
  await ctx.queue('digest');
  await ctx.advance();

  expect(ctx.started).toStrictEqual(['chat', 'chat', 'digest']);
});

test('it keeps the later look of a finished user turn out of a slot kept for the user', async () => {
  const ctx = await setupTest({ slots: 1, userSlots: 1 });

  await ctx.open('digest', 'chat');
  await ctx.say('chat');
  await ctx.end('chat', 'looks-again');
  await ctx.queue('digest');
  await ctx.advance();

  expect(ctx.started).toStrictEqual(['chat', 'digest']);
});
