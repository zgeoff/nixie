import { expect, test } from 'bun:test';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { conversation } from '../conversation.ts';
import { buildDoorbell } from './build-doorbell.ts';

async function setupTest() {
  const inbox = conversation();

  const testHost = await startTestHost({
    features: [inbox.feature, buildDoorbell(inbox.deliverFrom('front-door'))],
    startMs: 1_800_000_000_000,
  });

  return { owner: testHost.capability() };
}

test('it delivers a parcel notice from the front door under the key it is given', async () => {
  const ctx = await setupTest();

  await ctx.owner.act('doorbell.ring', { key: 'ring/1' });

  const read = await ctx.owner.act('conversation.read', {});

  expect(read).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    sources: [
      { type: 'conversation.message', id: expect.any(String) },
      { type: 'doorbell.ring', id: 'ring/1' },
    ],
    value: [
      {
        messageID: expect.any(String),
        atMs: 1_800_000_000_000,
        author: { kind: 'sender', sender: 'front-door' },
        state: 'present',
        text: 'Parcel at the door',
      },
    ],
  });
});
