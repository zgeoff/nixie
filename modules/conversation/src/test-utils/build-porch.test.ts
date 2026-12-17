import { expect, test } from 'bun:test';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { conversation } from '../conversation.ts';
import { buildPorch } from './build-porch.ts';

async function setupTest() {
  const inbox = conversation();

  const testHost = await startTestHost({
    features: [inbox.feature, buildPorch(inbox.readLastMessageAtMs)],
    startMs: 1_800_000_000_000,
  });

  return { owner: testHost.capability() };
}

test('it reads when the actor last posted, through the read port it is given', async () => {
  const ctx = await setupTest();

  await ctx.owner.act('conversation.post', { text: 'Morning' });

  const heard = await ctx.owner.act('porch.last-heard', { actorID: ctx.owner.actor.id });

  expect(heard).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    sources: [],
    value: 1_800_000_000_000,
  });
});
