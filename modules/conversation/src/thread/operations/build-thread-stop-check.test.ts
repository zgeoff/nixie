import { expect, test } from 'bun:test';
import { startThreadHost } from '../../test-utils/start-thread-host.ts';

function setupTest() {
  return startThreadHost();
}

test('it stops the check and leaves its thread open for a follow-up', async () => {
  const ctx = await setupTest();

  const entered = Promise.withResolvers<void>();

  ctx.scriptCheck({
    text: 'Counting.',
    gate: Promise.withResolvers<void>().promise,
    when: () => {
      entered.resolve();

      return true;
    },
  });

  ctx.scriptChat({ text: 'Stopped, as you asked.' });

  const created = await ctx.createThread('Count the pears.');

  await entered.promise;

  const stopped = await ctx.you().act('conversation.stop-check', {
    threadID: created.threadID,
    messageID: created.startMessageID,
  });

  await ctx.settle();

  const afterStop = await ctx.readThread(created.threadID);

  await ctx.send(created.threadID, 'How far did you get?');
  await ctx.settle();

  const page = await ctx.readThread(created.threadID);

  expect({
    stopped: stopped.kind,
    state: afterStop.state,
    startMessageID: afterStop.startMessageID,
    last: page.items.at(-1),
  }).toMatchObject({
    stopped: 'done',
    state: 'stopped',
    startMessageID: undefined,
    last: { text: 'Stopped, as you asked.' },
  });
});

test('it refuses to stop a check that has finished', async () => {
  const ctx = await setupTest();

  ctx.scriptCheck({ text: 'Twelve.' });

  const created = await ctx.createThread('Count the pears.');

  await ctx.settle();

  const result = await ctx.you().act('conversation.stop-check', {
    threadID: created.threadID,
    messageID: created.startMessageID,
  });

  expect(result).toMatchObject({ kind: 'refused', refusal: { kind: 'stale' } });
});

test('it says a thread that is not there is not found', async () => {
  const ctx = await setupTest();

  const result = await ctx
    .you()
    .act('conversation.stop-check', { threadID: 'nowhere', messageID: 'none' });

  expect(result).toMatchObject({ kind: 'refused', refusal: { kind: 'not-found' } });
});
