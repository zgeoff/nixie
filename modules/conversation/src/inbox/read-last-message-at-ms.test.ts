import { expect, test } from 'bun:test';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { conversation } from '../conversation.ts';
import { buildGarden } from '../test-utils/build-garden.ts';
import { buildPorch } from '../test-utils/build-porch.ts';
import { pickDoneValue } from '../test-utils/pick-done-value.ts';

async function setupTest() {
  const inbox = conversation();

  const testHost = await startTestHost({
    features: [
      inbox.feature,
      buildGarden(inbox.deliverFrom('garden-bot')),
      buildPorch(inbox.readLastMessageAtMs),
    ],
    startMs: 1_800_000_000_000,
  });

  return { clock: testHost.clock, owner: testHost.capability() };
}

test("it reads null for the time of an actor's newest message when the actor posted none", async () => {
  const ctx = await setupTest();
  const heard = await ctx.owner.act('porch.last-heard', { actorID: ctx.owner.actor.id });

  expect(heard).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    sources: [],
    value: null,
  });
});

test("it reads the time of an actor's newest message, and leaves out a sender's message after it", async () => {
  const ctx = await setupTest();

  await ctx.owner.act('conversation.post', { text: 'Morning' });

  ctx.clock.advance(60_000);

  await ctx.owner.act('conversation.post', { text: 'Off to work' });

  ctx.clock.advance(60_000);

  await ctx.owner.act('garden.send', {
    key: 'probe/7',
    text: 'Soil is dry in bed 3',
    noteID: 'n-1',
    failAfter: false,
  });

  const heard = await ctx.owner.act('porch.last-heard', { actorID: ctx.owner.actor.id });

  expect(heard).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    sources: [],
    value: 1_800_000_060_000,
  });
});

test("it still reads the time of an actor's newest message once that message is forgotten", async () => {
  const ctx = await setupTest();
  const posted = await ctx.owner.act('conversation.post', { text: 'My door code is 4417' });

  await ctx.owner.act('conversation.forget', { messageID: pickDoneValue(posted).messageID });

  const heard = await ctx.owner.act('porch.last-heard', { actorID: ctx.owner.actor.id });

  expect(pickDoneValue(heard)).toBe(1_800_000_000_000);
});
