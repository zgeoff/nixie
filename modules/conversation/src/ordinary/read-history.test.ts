import { expect, test } from 'bun:test';
import { createKernelPorts } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import type { RecordQuery } from '@heynixie/threads';
import { z } from 'zod';
import { createTestConversation } from '../test-utils/create-test-conversation.ts';
import { pickDoneValue } from '../test-utils/pick-done-value.ts';
import { startChatHost } from '../test-utils/start-chat-host.ts';
import { readHistory } from './read-history.ts';
import { schemas } from './schemas.ts';

async function setupTest() {
  const kernelPorts = createKernelPorts();
  const assistant = { id: 'assistant', label: 'Assistant' };

  const built = createTestConversation({
    capability: kernelPorts.capability,
    ownerID: 'owner',
    assistantID: assistant.id,
  });

  const host = await startTestHost({
    ports: kernelPorts,
    features: built.features,
    services: built.services,
    actors: [{ id: 'owner', label: 'Owner' }, assistant],
  });

  const [feature] = built.features;
  const owner = host.capability();

  return {
    host,
    feature,
    ordinary: built.ordinary,
    owner,
    threads: built.services[1],
    openThread: async (message: string) => {
      const opened = await owner.act('conversation.create-thread', { message });

      return schemas.threadIDInput.parse(pickDoneValue(opened).threadID);
    },
  };
}

test('it bounds inbox reads to newer rows when eligible canonical chat fills the page', async () => {
  const ctx = await setupTest();
  const threadID = await ctx.openThread('Set up the workshop.');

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

test('it stops paging inbox rows when a chat page is full', async () => {
  const ctx = await setupTest();
  const threadID = await ctx.openThread('Bring three brushes.');

  const send = async (message: string) => {
    const sent = await ctx.owner.act('conversation.send', {
      threadID,
      membershipVersion: 1,
      message,
    });

    return pickDoneValue(sent).messageID;
  };

  const forgottenID = await send('Bring two trays.');

  await send('Put the trays on the bench.');

  await ctx.owner.act('conversation.forget', { messageID: forgottenID });

  await send('The bench has room.');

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
])('it reads the newest $limit lines of chat past a fresh start, oldest first', async (row) => {
  const ctx = await setupTest();
  const threadID = await ctx.openThread('The first plan names the pond.');

  for (const message of [
    'The old plan names the kiln.',
    'The revised plan names the bench.',
    'The newest plan names the orchard.',
  ]) {
    await ctx.owner.act('conversation.send', { threadID, membershipVersion: 1, message });
  }

  await ctx.owner.act('conversation.start-fresh', { threadID });

  const chat = await ctx.host.read(ctx.feature, (tx) =>
    ctx.ordinary.readRecentChat(tx.wired, { threadID, limit: row.limit, agentID: 'shed-agent' }),
  );

  expect(chat).toStrictEqual(row.expected.map((text) => ({ who: 'user', text })));
});

test('it pages forwards past owner-only rows through posts and messages that only an inbox holds', async () => {
  const ctx = await startChatHost();
  const thread = await ctx.openThread('Count the shelves.');

  const threadID = thread.threadID;

  for (let index = 0; index < 52; index += 1) {
    await ctx.owner.act('conversation.start-fresh', { threadID });
  }

  await ctx.sendReading(thread.inboxID, 'n-1', 'Bed 1 is dry.');

  for (let number = 1; number <= 48; number += 1) {
    await ctx.owner.act('conversation.send', {
      threadID,
      membershipVersion: 1,
      message: `Check shelf ${String(number)}.`,
    });
  }

  await ctx.sendReading(thread.inboxID, 'n-2', 'Bed 2 is dry.');

  const first = await ctx.owner.act('conversation.history', { threadID });

  const cursor = z.object({ next: z.string() }).parse(pickDoneValue(first)).next;

  const second = await ctx.owner.act('conversation.history', { threadID, cursor });

  const firstTexts = pickDoneValue(first).items.map((item) => item.text);

  expect({
    count: firstTexts.length,
    opening: firstTexts.slice(0, 2),
    last: firstTexts.at(-1),
    second: pickDoneValue(second).items.map((item) => item.text),
    next: pickDoneValue(second).next,
  }).toStrictEqual({
    count: 50,
    opening: ['Count the shelves.', 'Bed 1 is dry.'],
    last: 'Check shelf 48.',
    second: ['Bed 2 is dry.'],
    next: null,
  });
});
