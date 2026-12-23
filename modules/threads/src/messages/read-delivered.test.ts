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

  const host = await startTestHost({ features: [desk.feature], services: [service] });

  await host.write(desk.feature, async (tx) => {
    await desk.work.open(tx.wired, { id: 'home', cause: [] });
    await desk.work.open(tx.wired, { id: 'shed', cause: [] });
  });

  return {
    send: (threadID: string, key: string) =>
      host.write(desk.feature, async (tx) => {
        const sent = await desk.messages.deliver(tx.wired, threadID, 'text', {
          key,
          value: { text: 'Sow the peas.' },
          copies: [],
          wake: false,
        });

        return sent.kind === 'accepted' ? sent.messageID : '';
      }),
    forget: (messageID: string) =>
      host.write(desk.feature, (tx) => desk.work.forgetMessage(tx.wired, 'home', messageID)),
    readDelivered: (keys: readonly string[]) =>
      host.read(desk.feature, (tx) => desk.messages.readDelivered(tx.wired, 'home', keys)),
  };
}

test('it says which of its messages a thread has and which were forgotten, and leaves out the rest', async () => {
  const ctx = await setupTest();

  await ctx.send('home', 'draft-7');

  const forgotten = await ctx.send('home', 'draft-8');

  await ctx.send('shed', 'draft-9');
  await ctx.forget(forgotten);

  const delivered = await ctx.readDelivered(['draft-7', 'draft-8', 'draft-9', 'draft-10']);

  expect(delivered).toStrictEqual(
    new Map([
      ['draft-7', 'present'],
      ['draft-8', 'forgotten'],
    ]),
  );
});
