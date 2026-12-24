import { expect, test } from 'bun:test';
import { startGarden } from '../test-utils/start-garden.ts';

function setupTest() {
  return startGarden();
}

test('it leaves no words of a forgotten message in the error of the request that sent it', async () => {
  const ctx = await setupTest();

  ctx.script({
    fail: { error: 'invalid_request', detail: 'cannot read "the quince by the gate"' },
  });

  const messageID = await ctx.say('Prune the quince by the gate.');

  await ctx.settle();

  const failures = ctx.turnEnds.map((end) => end.failure?.lastError);

  const traces = await ctx.forgetAndReadTraces({
    words: 'the quince by the gate',
    forget: () => ctx.forget(messageID),
  });

  expect({ failures, traces }).toStrictEqual({
    failures: [
      {
        text: 'cannot read "the quince by the gate"',
        sources: [{ type: 'threads.message', id: messageID }],
      },
    ],
    traces: {
      before: ['log: threads.delivered', 'log: agent.input', 'log: agent.request-ended'],
      after: [],
    },
  });
});

test('it keeps the error of a request once a message that the request never held is forgotten', async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'Pruned.' });

  const messageID = await ctx.say('Prune the quince.');

  await ctx.settle();
  await ctx.startFresh();

  ctx.script({ fail: { error: 'invalid_request', detail: 'the shed is full' } });

  await ctx.say('Water the beans.');
  await ctx.settle();
  await ctx.forget(messageID);
  await ctx.settle();

  const texts = await ctx.readRecordTexts();

  expect(texts).toContain('{"detail":"the shed is full"}');
});

test("it keeps nixie's own words for an error when what its request held was forgotten before the write", async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'Pruned.' }, { text: 'Hello.' });

  const messageID = await ctx.say('Prune the quince by the gate.', { atMs: 1 });

  const replying = Promise.withResolvers<void>();
  const queued = Promise.withResolvers<void>();

  ctx.hooks.replied = async () => {
    delete ctx.hooks.replied;
    replying.resolve();

    await queued.promise;

    throw new Error('no room to note "the quince by the gate"');
  };

  ctx.clock.advance(1);

  await replying.promise;

  // It waits for the write that is about to fail, and runs before the one that keeps the error.
  const forgetting = ctx.forget(messageID);

  queued.resolve();

  await forgetting;

  await ctx.settle();

  const texts = await ctx.readRecordTexts();

  expect({
    holding: texts.filter((text) => text.includes('the quince by the gate')),
    says: texts.filter((text) => text.includes('something that was forgotten')),
  }).toStrictEqual({
    holding: [],
    says: ['{"detail":"the error may repeat something that was forgotten"}'],
  });
});
