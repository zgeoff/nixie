import { expect, test } from 'bun:test';
import { createKernelPorts, defineFeature, done } from '@heynixie/kernel';
import type { ActionID, Actor, Scope } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { threads } from '../threads.ts';

interface PostScope extends Scope {
  readonly name: 'post';
  readonly tables: object;
  readonly subjects: 'post.card';
}

interface Sent {
  readonly threadID: string;
  readonly text: string;
  readonly zone?: string;
}

async function setupTest(options: { readonly homeZone?: string } = {}) {
  const kernelPorts = createKernelPorts();

  const words = z.object({
    threadID: z.string(),
    text: z.string(),
    zone: z.string().optional(),
  });

  const empty = z.object({});
  const stamp = z.object({ zone: z.string() });
  const sent = z.object({ messageID: z.string() });
  const impact = { changesData: true, undoable: true, destinations: [], widensAccess: false };
  const user: Actor = { id: 'user', label: 'User' };
  const assistant: Actor = { id: 'assistant', label: 'Assistant' };

  const service = threads.create({
    capability: kernelPorts.capability,
    worker: assistant.id,
    isUserMessage: (id) => id === user.id,
    operationsFor: () => [],
    isKindNamed: () => true,
    wakeLimit: { times: 4 },
    ...options,
  });

  const work = threads.runners.use<PostScope>({ slots: 1, runStep: () => Promise.resolve() });

  const kit = defineFeature<object>()({
    name: 'post',
    subjects: { card: { shortIDPrefix: 'crd', forget: 'plain' } },
    migrations: [],
    uses: {
      messages: threads.messages.use({}),
      work,
    },
  });

  const feature = kit.feature({
    operations: {
      'post.send': kit.operation({
        description: 'Sends words to a thread.',
        input: words,
        output: sent,
        impact: () => impact,
        describe: () => ({ sentence: 'Send words', fields: [] }),
        apply: async (tx, input) => {
          const delivered = await kit.uses.messages.deliver(tx.wired, input.threadID, 'text', {
            key: input.text,
            value: {
              text: input.text,
              ...(input.zone === undefined ? {} : { zone: input.zone }),
            },

            wake: false,
            from: { action: tx.action },
          });

          invariant(delivered.kind === 'accepted', 'the thread is open');

          return done({ messageID: delivered.messageID });
        },
      }),

      // Reads a local time, as setting a trigger does, and names no source of its own.
      'post.stamp': kit.operation({
        description: 'Stamps a card with the zone.',
        input: empty,
        output: stamp,
        impact: () => impact,
        describe: () => ({ sentence: 'Stamp a card', fields: [] }),
        apply: async (tx) => {
          const zone = await service.readZone(tx.wired);

          return done({ zone });
        },
      }),
    },
    projections: [],
  });

  const host = await startTestHost({
    ports: kernelPorts,
    features: [feature],
    services: [service],
    actors: [user, assistant],
  });

  await host.write(feature, async (tx) => {
    await kit.uses.work.open(tx.wired, { id: 'home', cause: [] });
    await kit.uses.work.open(tx.wired, { id: 'shed', cause: [] });
  });

  const sendAs = async (actor: Actor, input: Sent): Promise<string> => {
    const result = await host.host.capability(actor, ['post.send']).actByName('post.send', input);

    invariant(result.kind === 'done', 'the words were sent');

    return sent.parse(result.value).messageID;
  };

  return {
    send: (input: Sent) => sendAs(user, input),
    sendAsAssistant: (input: Sent) => sendAs(assistant, input),
    stamp: async () => {
      const stamped = await host.capability().actByName('post.stamp', {});

      invariant('actionID' in stamped, 'a stamp is recorded');

      return stamped.actionID;
    },
    forget: (messageID: string) =>
      host.capability().actByName('kernel.forget', {
        subject: { type: 'threads.message', id: messageID },
      }),
    readResult: async (actionID: ActionID) => {
      const read = await host.capability().act('kernel.result', { actionID });

      return read.kind === 'done' ? read.value.result : read;
    },
    read: () =>
      host.read(feature, async (tx) => ({
        zone: await service.readZone(tx.wired),
        source: await service.readZoneSource(tx.wired),
      })),
  };
}

test("it reads the zone of the user's newest message that carries one, in any thread", async () => {
  const ctx = await setupTest();

  await ctx.send({ threadID: 'home', text: 'Prune the figs', zone: 'Asia/Tokyo' });
  await ctx.send({ threadID: 'shed', text: 'Oil the shears', zone: 'Europe/Lisbon' });
  await ctx.send({ threadID: 'home', text: 'And the pears' });

  const found = await ctx.read();

  expect(found).toStrictEqual({ zone: 'Europe/Lisbon', source: 'message' });
});

test.each([
  ['the home zone', { homeZone: 'Australia/Sydney' }, 'Australia/Sydney'],
  ['UTC with no home zone', {}, 'UTC'],
])('it reads %s when no message carries a zone', async (_case, options, zone) => {
  const ctx = await setupTest(options);

  await ctx.send({ threadID: 'home', text: 'Prune the figs' });

  const found = await ctx.read();

  expect(found).toStrictEqual({ zone, source: 'settings' });
});

test('it passes over a zone the runtime cannot format, and what others send', async () => {
  const ctx = await setupTest();

  await ctx.send({ threadID: 'home', text: 'Prune the figs', zone: 'Asia/Tokyo' });
  await ctx.send({ threadID: 'home', text: 'Oil the shears', zone: 'Atlantis/Poseidonia' });
  await ctx.send({ threadID: 'home', text: 'Sweep the path', zone: 'Atlantis/Harbour' });
  await ctx.sendAsAssistant({ threadID: 'home', text: 'All done', zone: 'Europe/Lisbon' });

  const found = await ctx.read();

  expect(found).toStrictEqual({ zone: 'Asia/Tokyo', source: 'message' });
});

test('it goes back to the message before one that was forgotten', async () => {
  const ctx = await setupTest();

  await ctx.send({ threadID: 'home', text: 'Prune the figs', zone: 'Asia/Tokyo' });

  const newest = await ctx.send({
    threadID: 'home',
    text: 'Oil the shears',
    zone: 'Europe/Lisbon',
  });

  await ctx.forget(newest);

  const found = await ctx.read();

  expect(found).toStrictEqual({ zone: 'Asia/Tokyo', source: 'message' });
});

test('it keeps the result of an action that read the zone when the message is forgotten', async () => {
  const ctx = await setupTest();
  const sent = await ctx.send({ threadID: 'home', text: 'Prune the figs', zone: 'Asia/Tokyo' });
  const stampedID = await ctx.stamp();

  await ctx.forget(sent);

  const kept = await ctx.readResult(stampedID);

  expect(kept).toMatchObject({
    kind: 'done',
    value: { zone: 'Asia/Tokyo' },
  });
});

test('it refuses a home zone that is no zone', async () => {
  await expect(setupTest({ homeZone: 'Mars/Olympus' })).rejects.toThrowWithMessage(
    Error,
    /homeZone is Mars\/Olympus/u,
  );
});
