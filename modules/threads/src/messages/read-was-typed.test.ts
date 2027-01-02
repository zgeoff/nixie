import { expect, test } from 'bun:test';
import { createKernelPorts, defineFeature, done } from '@heynixie/kernel';
import type { Actor } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { z } from 'zod';
import { buildBench, buildDesk } from '../test-utils/index.ts';
import { threads } from '../threads.ts';

async function setupTest() {
  const kernelPorts = createKernelPorts();
  const link = 'https://seeds.test/guide?page=2';
  const user: Actor = { id: 'user', label: 'User' };
  const assistant: Actor = { id: 'assistant', label: 'Assistant' };
  const desk = buildDesk({ model: () => Promise.resolve({ text: '' }) });

  // Hears a note of the user's 50 times on the thread of a call.
  const bench = buildBench({
    runStep: async (step) => {
      const unread = await step.unread();

      await step.commit(async (tx) => {
        await tx.take(unread);

        for (const index of Array.from({ length: 50 }).keys()) {
          await tx.hear({ text: `an unrelated note number ${String(index)}` });
        }
      });
    },
  });

  // Words under a type of the feature's own, as a conversation posts them.
  const words = z.object({ text: z.string() });

  const posted = threads.messages.type({
    value: words,
    hasWords: true,
  });

  // Posts as whoever acts, with the parts that were pasted.
  const kit = defineFeature<object>()({
    name: 'post',
    subjects: {},
    migrations: [],
    uses: { messages: threads.messages.use({ posted }) },
  });

  const span = z.object({ start: z.int(), end: z.int(), source: z.literal('pasted') });
  const said = z.object({ threadID: z.string(), text: z.string(), pasted: z.array(span) });
  const written = z.object({ threadID: z.string(), text: z.string() });

  const post = kit.feature({
    operations: {
      'post.write': kit.operation({
        description: 'Posts words to a thread, and wakes it.',
        input: written,
        output: z.null(),
        impact: () => ({
          changesData: true,
          undoable: true,
          destinations: [],
          widensAccess: false,
        }),
        describe: () => ({ sentence: 'Post something', fields: [] }),
        apply: async (tx, input) => {
          await kit.uses.messages.deliver(tx.wired, input.threadID, 'posted', {
            key: tx.action.id,
            value: { text: input.text },

            wake: true,
            from: { action: tx.action },
          });

          return done(null);
        },
      }),
      'post.say': kit.operation({
        description: 'Says something to a thread.',
        input: said,
        output: z.string(),
        impact: () => ({
          changesData: true,
          undoable: true,
          destinations: [],
          widensAccess: false,
        }),
        describe: () => ({ sentence: 'Say something', fields: [] }),
        apply: async (tx, input) => {
          const delivered = await kit.uses.messages.deliver(tx.wired, input.threadID, 'text', {
            key: tx.action.id,
            value: { text: input.text, pasted: input.pasted },

            wake: false,
            from: { action: tx.action },
          });

          const messageID = delivered.kind === 'accepted' ? delivered.messageID : '';

          return done(messageID);
        },
      }),
    },
  });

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
    features: [desk.feature, bench.feature, post],
    services: [service],
    actors: [user, assistant],
  });

  await host.write(desk.feature, async (tx) => {
    await desk.work.open(tx.wired, { id: 'home', cause: [] });
    await desk.work.open(tx.wired, { id: 'shed', cause: [] });
  });

  await host.write(bench.feature, (tx) => bench.work.open(tx.wired, { id: 'call', cause: [] }));

  return {
    link,
    post: (threadID: string, text: string) =>
      host.capability().actByName('post.write', { threadID, text }),
    listen: () => host.runWorker('threads.bench-1'),
    say: async (threadID: string, text: string, pasted: readonly [number, number][] = []) => {
      const result = await host.capability().actByName('post.say', {
        threadID,
        text,
        pasted: pasted.map((part) => ({ start: part[0], end: part[1], source: 'pasted' })),
      });

      return result.kind === 'done' ? String(result.value) : '';
    },
    forget: (messageID: string) =>
      host.write(desk.feature, (tx) => desk.work.forgetMessage(tx.wired, 'home', messageID)),
    wasTyped: (text: string, threadID = 'home') =>
      host.read(desk.feature, (tx) =>
        service.wasTyped(
          tx.wired,
          {
            cause: [
              { type: 'threads.thread', id: 'shed' },
              { type: 'threads.thread', id: threadID },
            ],
          },
          text,
        ),
      ),
  };
}

test('it counts a link that the user typed inside a message', async () => {
  const ctx = await setupTest();

  await ctx.say('home', `please read ${ctx.link} for me`);

  const isTyped = await ctx.wasTyped(ctx.link);

  expect(isTyped).toBe(true);
});

test('it does not count a link that the user pasted', async () => {
  const ctx = await setupTest();

  await ctx.say('home', `please read ${ctx.link} for me`, [[12, 12 + ctx.link.length]]);

  const isTyped = await ctx.wasTyped(ctx.link);

  expect(isTyped).toBe(false);
});

test('it does not count a link that the user typed only in part', async () => {
  const ctx = await setupTest();

  await ctx.say('home', `please read ${ctx.link} for me`, [[30, 12 + ctx.link.length]]);

  const isTyped = await ctx.wasTyped(ctx.link);

  expect(isTyped).toBe(false);
});

test('it does not count a message that a forget erased', async () => {
  const ctx = await setupTest();
  const messageID = await ctx.say('home', `please read ${ctx.link} for me`);

  await ctx.forget(messageID);

  const isTyped = await ctx.wasTyped(ctx.link);

  expect(isTyped).toBe(false);
});

test('it does not count a message older than the newest 50', async () => {
  const ctx = await setupTest();

  await ctx.say('home', `please read ${ctx.link} for me`);

  for (const index of Array.from({ length: 50 }).keys()) {
    await ctx.say('home', `an unrelated note number ${String(index)}`);
  }

  const isTyped = await ctx.wasTyped(ctx.link);

  expect(isTyped).toBe(false);
});

test('it does not count a message of another thread in the cause', async () => {
  const ctx = await setupTest();

  await ctx.say('shed', `please read ${ctx.link} for me`);

  const isTyped = await ctx.wasTyped(ctx.link);

  expect(isTyped).toBe(false);
});

test('it counts words that a feature posts under a type of its own', async () => {
  const ctx = await setupTest();

  await ctx.post('home', `please read ${ctx.link} for me`);

  const isTyped = await ctx.wasTyped(ctx.link);

  expect(isTyped).toBe(true);
});

test('it does not count a message that 50 heard ones came after', async () => {
  const ctx = await setupTest();

  await ctx.post('call', `please read ${ctx.link} for me`);

  const before = await ctx.wasTyped(ctx.link, 'call');

  await ctx.listen();

  expect({ before, after: await ctx.wasTyped(ctx.link, 'call') }).toStrictEqual({
    before: true,
    after: false,
  });
});
