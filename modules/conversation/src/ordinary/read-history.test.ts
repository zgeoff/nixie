import { expect, test } from 'bun:test';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { search } from '@heynixie/search';
import { buildFakeEncoderSession, buildFakeKeywordIndex } from '@heynixie/search/test-utils';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { CONVERSATION_THREAD_ID } from '../constants.ts';
import { createTestConversation } from '../test-utils/create-test-conversation.ts';
import { pickDoneValue } from '../test-utils/pick-done-value.ts';
import { schemas } from './schemas.ts';

async function setupTest() {
  const assistant = { id: 'assistant', label: 'Assistant' };

  const built = createTestConversation({
    ownerID: 'owner',
    assistantID: assistant.id,
    ordinary: {
      userID: 'owner',
      originalAgentID: 'first-agent',
      readAgentID: () => Promise.resolve('first-agent'),
      readAgentName: () => Promise.resolve(null),
      resolveAgent: () => Promise.resolve({ agentID: 'first-agent' }),
      scrubText: (text) => text,
      giveWithoutRecipients: () => Promise.resolve(null),
    },
  });

  const searching = search.create({
    openKeywordIndex: buildFakeKeywordIndex,
    encoder: { id: 'test', open: () => Promise.resolve(buildFakeEncoderSession({ meanings: {} })) },
    report: () => {},
  });

  const host = await startTestHost({
    features: built.features,
    services: [...built.services, searching],
    actors: [{ id: 'owner', label: 'Owner' }, assistant],
  });

  const [feature] = built.features;

  await host.write(feature, (tx) => built.open(tx.wired));

  return { owner: host.capability() };
}

test('it pages forwards past owner-only rows through mixed native and canonical history', async () => {
  const ctx = await setupTest();

  const threadID = schemas.threadIDInput.parse(CONVERSATION_THREAD_ID);

  for (let index = 0; index < 52; index += 1) {
    await ctx.owner.act('conversation.start-fresh', {});
  }

  const native = await ctx.owner.act('conversation.post', { text: 'The old plan names the kiln.' });

  invariant(native.kind === 'done');

  for (let number = 1; number <= 49; number += 1) {
    await ctx.owner.act('conversation.send', {
      threadID,
      membershipVersion: 1,
      message: `Check shelf ${String(number)}.`,
    });
  }

  const last = await ctx.owner.act('conversation.post', { text: 'The new plan names the bench.' });

  invariant(last.kind === 'done');

  const first = await ctx.owner.act('conversation.history', { threadID });

  const cursor = z.object({ next: z.string() }).parse(pickDoneValue(first)).next;

  const second = await ctx.owner.act('conversation.history', { threadID, cursor });

  const firstPage = JSON.stringify(pickDoneValue(first));
  const secondPage = JSON.stringify(pickDoneValue(second));

  expect({
    firstHasNative: firstPage.includes(native.value.messageID),
    firstHasLastCanonical: firstPage.includes('Check shelf 49.'),
    firstHasLastNative: firstPage.includes(last.value.messageID),
    secondHasLastNative: secondPage.includes(last.value.messageID),
    secondHasLastCanonical: secondPage.includes('Check shelf 49.'),
    next: pickDoneValue(second).next,
  }).toStrictEqual({
    firstHasNative: true,
    firstHasLastCanonical: true,
    firstHasLastNative: false,
    secondHasLastNative: true,
    secondHasLastCanonical: false,
    next: null,
  });
});
