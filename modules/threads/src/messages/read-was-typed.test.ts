import { expect, test } from 'bun:test';
import { defineFeature, done } from '@heynixie/kernel';
import type { Actor } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { z } from 'zod';
import { buildDesk } from '../test-utils/index.ts';
import { threads } from '../threads.ts';

async function setupTest() {
  const link = 'https://seeds.test/guide?page=2';
  const user: Actor = { id: 'user', label: 'User' };
  const assistant: Actor = { id: 'assistant', label: 'Assistant' };
  const desk = buildDesk({ model: () => Promise.resolve({ text: '' }) });

  // Posts as whoever acts, with the parts that were pasted.
  const kit = defineFeature<object>()({
    name: 'post',
    subjects: {},
    migrations: [],
    uses: { messages: threads.messages.use({}) },
  });

  const span = z.object({ start: z.int(), end: z.int(), source: z.literal('pasted') });
  const said = z.object({ threadID: z.string(), text: z.string(), pasted: z.array(span) });

  const post = kit.feature({
    operations: {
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
            copies: [],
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
    actorID: assistant.id,
    userID: user.id,
    operationsFor: () => [],
    isKindNamed: () => true,
    wakeLimit: { times: 4, tells: 'home' },
  });

  const host = await startTestHost({
    features: [desk.feature, post],
    services: [service],
    actors: [user, assistant],
  });

  await host.write(desk.feature, async (tx) => {
    await desk.work.open(tx.wired, { id: 'home', cause: [] });
    await desk.work.open(tx.wired, { id: 'shed', cause: [] });
  });

  return {
    link,
    say: async (threadID: string, text: string, pasted: readonly [number, number][] = []) => {
      const posted = await host.capability().actByName('post.say', {
        threadID,
        text,
        pasted: pasted.map((part) => ({ start: part[0], end: part[1], source: 'pasted' })),
      });

      return posted.kind === 'done' ? String(posted.value) : '';
    },
    forget: (messageID: string) =>
      host.write(desk.feature, (tx) => desk.work.forgetMessage(tx.wired, 'home', messageID)),
    wasTyped: (text: string) =>
      host.read(desk.feature, (tx) =>
        service.wasTyped(
          tx.wired,
          {
            cause: [
              { type: 'threads.thread', id: 'shed' },
              { type: 'threads.thread', id: 'home' },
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
