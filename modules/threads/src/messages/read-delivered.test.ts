import { expect, test } from 'bun:test';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { buildDesk } from '../test-utils/index.ts';
import { threads } from '../threads.ts';

async function setupTest() {
  const desk = buildDesk({ model: () => Promise.resolve({ text: '' }) });

  const service = threads.create({
    actorID: 'assistant',
    userID: 'owner',
    operationsFor: () => [],
    isKindNamed: () => true,
    wakeLimit: { times: 4, tells: 'home' },
  });

  const host = await startTestHost({
    features: [desk.feature],
    services: [service],
    actors: [
      { id: 'owner', label: 'Owner' },
      { id: 'assistant', label: 'Assistant' },
    ],
  });

  await host.write(desk.feature, async (tx) => {
    await desk.work.open(tx.wired, { id: 'home', cause: [] });
    await desk.work.open(tx.wired, { id: 'shed', cause: [] });
  });

  return {
    runStep: () => host.runWorker('threads.desk-1'),
    send: (threadID: string, key: string, wake = false) =>
      host.write(desk.feature, async (tx) => {
        const sent = await desk.messages.deliver(tx.wired, threadID, 'text', {
          key,
          value: { text: 'Sow the peas.' },

          wake,
        });

        return sent.kind === 'accepted' ? sent.messageID : '';
      }),
    forget: (messageID: string) =>
      host.write(desk.feature, (tx) => desk.work.forgetMessage(tx.wired, 'home', messageID)),
    readDelivered: (keys: readonly string[]) =>
      host.read(desk.feature, (tx) => desk.messages.readDelivered(tx.wired, 'home', keys)),
  };
}

test('it says which of its messages a thread read, has yet to read and lost to a forget, and leaves out the rest', async () => {
  const ctx = await setupTest();

  await ctx.send('home', 'draft-6', true);
  await ctx.runStep();
  await ctx.send('home', 'draft-7');

  const forgotten = await ctx.send('home', 'draft-8');

  await ctx.send('shed', 'draft-9');

  const keys = ['draft-6', 'draft-7', 'draft-8', 'draft-9', 'draft-10'];

  const before = await ctx.readDelivered(keys);

  await ctx.forget(forgotten);

  const after = await ctx.readDelivered(keys);

  expect({ before, after }).toStrictEqual({
    before: new Map([
      ['draft-6', 'present'],
      ['draft-7', 'unread'],
      ['draft-8', 'unread'],
    ]),
    after: new Map([
      ['draft-6', 'present'],
      ['draft-7', 'unread'],
      ['draft-8', 'forgotten'],
    ]),
  });
});

test('it distinguishes reading a message from taking its empty place after erasure', async () => {
  const ctx = await setupTest();
  const heard = await ctx.send('home', 'heard', true);
  const missed = await ctx.send('home', 'missed');

  await ctx.forget(missed);
  await ctx.runStep();
  await ctx.forget(heard);

  const states = await ctx.readDelivered(['heard', 'missed']);

  expect(states).toStrictEqual(
    new Map([
      ['heard', 'present'],
      ['missed', 'forgotten'],
    ]),
  );
});
