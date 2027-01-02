import { expect, test } from 'bun:test';
import { createKernelPorts } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { search } from '@heynixie/search';
import { buildFakeEncoderSession, buildFakeKeywordIndex } from '@heynixie/search/test-utils';
import type { RecordQuery } from '@heynixie/threads';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { CONVERSATION_THREAD_ID } from '../constants.ts';
import { createTestConversation } from '../test-utils/create-test-conversation.ts';
import { pickDoneValue } from '../test-utils/pick-done-value.ts';
import { readHistory } from './read-history.ts';
import { schemas } from './schemas.ts';

async function setupTest() {
  const kernelPorts = createKernelPorts();
  const assistant = { id: 'assistant', label: 'Assistant' };

  const built = createTestConversation({
    capability: kernelPorts.capability,
    ownerID: 'owner',
    assistantID: assistant.id,
    ordinary: {
      isUser: (id) => id === 'owner',
      initialAgentID: 'first-agent',
      readAgentID: () => Promise.resolve('first-agent'),
      readAgentName: (_wired, agentID) => Promise.resolve(`The ${agentID}`),
      resolveAgent: () => Promise.resolve({ agentID: 'first-agent' }),
      scrubText: (text) => text,
      giveWithoutRecipients: () => Promise.resolve(null),
      stopMembershipTriggers: () => Promise.resolve([]),
      readMembershipTriggers: () => Promise.resolve([]),
    },
  });

  const searching = search.create({
    openKeywordIndex: buildFakeKeywordIndex,
    encoder: { id: 'test', open: () => Promise.resolve(buildFakeEncoderSession({ meanings: {} })) },
    report: () => {},
  });

  const host = await startTestHost({
    ports: kernelPorts,
    features: built.features,
    services: [...built.services, searching],
    actors: [{ id: 'owner', label: 'Owner' }, assistant],
  });

  const [feature] = built.features;
  const ordinary = built.ordinary;

  invariant(ordinary !== undefined);

  await host.write(feature, (tx) => built.open(tx.wired));

  return { host, feature, ordinary, owner: host.capability(), threads: built.services[1] };
}

test('it bounds inbox reads to newer rows when eligible canonical chat fills the page', async () => {
  const ctx = await setupTest();

  const threadID = schemas.threadIDInput.parse(CONVERSATION_THREAD_ID);

  await ctx.owner.act('conversation.send', {
    threadID,
    membershipVersion: 1,
    message: 'The sanding block is on the pegboard.',
  });

  const recent = await ctx.owner.act('conversation.send', {
    threadID,
    membershipVersion: 1,
    message: 'The vise is beside the window.',
  });

  const forgotten = pickDoneValue(recent);

  await ctx.host.write(ctx.feature, (tx) =>
    ctx.ordinary.forgetMessage(tx.wired, { threadID, messageID: forgotten.messageID }),
  );

  const queries: RecordQuery[] = [];

  const page = await ctx.host.read(ctx.feature, (tx) =>
    readHistory(
      tx,
      { threadID, isNewest: true, isChatOnly: true, limit: 1 },
      {
        readRecord: (_inboxID, query) => {
          queries.push(query);

          return Promise.resolve([]);
        },
        wordForUser: () => Promise.resolve(null),
      },
    ),
  );

  expect({
    text: page.map((message) => message.words?.text),
    lowerBounds: queries.map((query) => query.fromSeq),
  }).toStrictEqual({
    text: ['The sanding block is on the pegboard.'],
    lowerBounds: [(page[0]?.seq ?? 0) + 1],
  });
});

test('it stops paging inbox rows when a mixed chat page is full', async () => {
  const ctx = await setupTest();

  const threadID = schemas.threadIDInput.parse(CONVERSATION_THREAD_ID);

  await ctx.owner.act('conversation.post', { text: 'Bring three brushes.' });

  const forgotten = await ctx.owner.act('conversation.post', { text: 'Bring two trays.' });

  await ctx.owner.act('conversation.post', { text: 'Put the trays on the bench.' });
  await ctx.owner.act('conversation.forget', { messageID: pickDoneValue(forgotten).messageID });

  await ctx.owner.act('conversation.send', {
    threadID,
    membershipVersion: 1,
    message: 'The bench has room.',
  });

  const queries: RecordQuery[] = [];

  const page = await ctx.host.read(ctx.feature, (tx) =>
    readHistory(
      tx,
      { threadID, isNewest: true, isChatOnly: true, limit: 2 },
      {
        readRecord: (inboxID, query) => {
          queries.push(query);

          return ctx.threads.readRecord(tx.wired, inboxID, query);
        },
        wordForUser: () => Promise.resolve(null),
      },
    ),
  );

  expect({ reads: queries.length, text: page.map((message) => message.words?.text) }).toStrictEqual(
    {
      reads: 1,
      text: ['Put the trays on the bench.', 'The bench has room.'],
    },
  );
});

test.each([
  { limit: 1, expected: ['The newest plan names the orchard.'] },
  {
    limit: 3,
    expected: [
      'The old plan names the kiln.',
      'The revised plan names the bench.',
      'The newest plan names the orchard.',
    ],
  },
])(
  'it merges recent canonical chat and chat held only in an inbox within a $limit-line page',
  async (fixture) => {
    const ctx = await setupTest();

    const threadID = schemas.threadIDInput.parse(CONVERSATION_THREAD_ID);

    await ctx.owner.act('conversation.post', { text: 'The old plan names the kiln.' });

    await ctx.owner.act('conversation.send', {
      threadID,
      membershipVersion: 1,
      message: 'The revised plan names the bench.',
    });

    await ctx.owner.act('conversation.post', { text: 'The newest plan names the orchard.' });

    await ctx.owner.act('conversation.start-fresh', {
      threadID: schemas.threadIDInput.parse(CONVERSATION_THREAD_ID),
    });

    const chat = await ctx.host.read(ctx.feature, (tx) =>
      ctx.ordinary.readRecentChat(tx.wired, {
        threadID: 'conversation',
        limit: fixture.limit,
        agentID: 'first-agent',
      }),
    );

    expect(chat).toStrictEqual(fixture.expected.map((text) => ({ who: 'user', text })));
  },
);

test('it pages forwards past owner-only rows through mixed native and canonical history', async () => {
  const ctx = await setupTest();

  const threadID = schemas.threadIDInput.parse(CONVERSATION_THREAD_ID);

  for (let index = 0; index < 52; index += 1) {
    await ctx.owner.act('conversation.start-fresh', {
      threadID: schemas.threadIDInput.parse(CONVERSATION_THREAD_ID),
    });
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
