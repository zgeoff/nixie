import { expect, test } from 'bun:test';
import type { ScriptedReply } from '@heynixie/agent/test-utils';
import { field } from '@heynixie/kernel';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { buildAssistantMemory } from '../test-utils/build-assistant-memory.ts';
import { postTestMessage } from '../test-utils/post-test-message.ts';
import { readTestMessages } from '../test-utils/read-test-messages.ts';
import { readTestThread } from '../test-utils/read-test-thread.ts';
import { startAssistantTestHost } from './test-utils/start-assistant-test-host.ts';

async function setupTest(
  startAt: string,
  replies: readonly ScriptedReply[] = Array.from({ length: 12 }, () => ({ text: 'Noted.' })),
) {
  const testHost = await startAssistantTestHost(replies, {
    startAtMs: Date.parse(startAt),
    isClockStill: true,
    isStoreInMemory: true,
    homeZone: 'Australia/Sydney',
  });

  const you = testHost.nixie.you;

  const readTexts = async () => {
    const read = await readTestMessages(you);

    invariant(read.kind === 'done', `the read ended ${read.kind}`);

    return read.value.map((message) => message.text);
  };

  return {
    you,

    // Opens a thread and waits for its answer, so its turn reorders no later thread.
    openDesk: async () => {
      const thread = await testHost.openThread('Open the desk.');

      await waitFor(async () => {
        const texts = await readTexts();

        expect(texts).toHaveLength(2);
      });

      return thread;
    },
    host: testHost.nixie.host,
    actors: testHost.nixie.actors,
    listAgents: testHost.nixie.listAgents,
    readTexts,

    // What the newest request whose system prompt holds these words says.
    readInputOf: (words: string) => {
      const request = testHost.scripted.requests.findLast((one) => one.system.includes(words));

      return JSON.stringify(request?.messages);
    },

    // Each request's messages, one line each.
    readRequests: () =>
      testHost.scripted.requests.map((request) =>
        request.messages.map((message) => JSON.stringify(message)),
      ),
    countRequestsFor: (name: string) =>
      testHost.scripted.requests.filter((request) => request.system.includes(name)).length,

    // The system prompt of the newest request.
    readSystem: () => testHost.scripted.requests.at(-1)?.system,

    // Posts from a device in a zone, and returns once the model has answered.
    post: async (text: string, zone: string) => {
      const before = await readTexts();
      const posted = await postTestMessage(you, { message: text, zone });

      invariant(posted.kind === 'done', `the post ended ${posted.kind}`);

      await waitFor(async () => {
        const after = await readTexts();

        expect(after).toHaveLength(before.length + 2);
      });
    },
  };
}

test('it tells an agent that has memory and no recall tool nothing about recall', async () => {
  const ctx = await setupTest('2027-05-08T00:00:00Z');

  await ctx.post('My name is Robin.', 'Australia/Sydney');

  const thread = await readTestThread(ctx.you);
  const messages = await readTestMessages(ctx.you);

  invariant(thread !== null, 'the post opened a thread');
  invariant(messages.kind === 'done', 'the conversation loaded');

  const remembered = await buildAssistantMemory(ctx, thread).act('memory.remember', {
    text: 'Name is Robin',
    gist: 'their name',
    topic: 'people',
    subject: 'owner',
    sourceIDs: messages.value
      .slice(0, 1)
      .map((message) => ({ type: 'conversation.message', id: message.messageID })),

    // the other agent reads only what is system
    isSystem: true,
  });

  const kept = await buildAssistantMemory(ctx, thread).act('memory.remember', {
    text: 'Likes green tea',
    gist: 'their tea',
    topic: 'people',
    subject: 'owner',
    sourceIDs: [{ type: 'threads.thread', id: thread.inboxID }],
  });

  invariant(kept.kind === 'done', () => JSON.stringify(kept));

  const agent = await ctx.you.act('agents.create', { name: 'Juniper', tools: [], memory: true });

  invariant(agent.kind === 'done' && remembered.kind === 'done', () =>
    JSON.stringify([agent, remembered]),
  );

  await ctx.you.act('conversation.create-thread', {
    agentID: agent.value.agentID,
    message: 'Good morning.',
  });

  const index = await waitFor(() => {
    const found = /type=\\"memory-index\\".*?<\/system-message/su.exec(
      ctx.readInputOf('Juniper'),
    )?.[0];

    invariant(found !== undefined, 'no request carries the memory index yet');

    return found;
  });

  expect({
    hasItem: index.includes(`[${remembered.value.shortID}] their name`),
    hasAssistantItem: index.includes('their tea'),
    namesRecall: index.includes('memory_recall'),
  }).toStrictEqual({ hasItem: true, hasAssistantItem: false, namesRecall: false });
});

test('it tells the agent of a newer thread what you changed in memory meanwhile', async () => {
  const ctx = await setupTest('2027-05-08T00:00:00Z');
  const desk = await ctx.openDesk();

  const remembered = await buildAssistantMemory(ctx, desk).act('memory.remember', {
    text: 'The gate code is 4417',
    gist: 'gate code',
    topic: 'garden',
    subject: 'owner',
    sourceIDs: [{ type: 'threads.thread', id: desk.inboxID }],
  });

  const opened = await ctx.you.act('conversation.create-thread', { message: 'Plan the orchard.' });

  invariant(remembered.kind === 'done' && opened.kind === 'done', () =>
    JSON.stringify([remembered, opened]),
  );

  const readRequestWith = (words: string) =>
    waitFor(() => {
      const request = ctx.readRequests().find((messages) => messages.join('').includes(words));

      invariant(request !== undefined, `no request says "${words}" yet`);

      return request.join('');
    });

  await readRequestWith('Plan the orchard.');

  await ctx.you.act('memory.edit', {
    itemID: remembered.value.itemID,
    version: 1,
    text: 'The gate code is 9052',
  });

  await ctx.you.act('conversation.send', {
    threadID: field.id('conversation.thread').parse(opened.value.threadID),
    membershipVersion: 1,
    message: 'Now the hedge.',
  });

  const request = await readRequestWith('Now the hedge.');

  expect(request).toMatch(/Changed in memory.*The gate code is 9052/su);
});

test('it gives each agent of one thread its own memories and the system ones, and no others', async () => {
  const ctx = await setupTest('2027-05-08T00:00:00Z');
  const desk = await ctx.openDesk();
  const created = await ctx.you.act('agents.create', { name: 'Juniper', memory: true });
  const actors = await ctx.you.act('kernel.actors', {});

  invariant(created.kind === 'done' && actors.kind === 'done', () => JSON.stringify(created));

  const juniper = actors.value.find((actor) => actor.label === 'Juniper');

  invariant(juniper !== undefined, 'Juniper has an actor');

  const remember = {
    topic: 'people',
    subject: 'owner' as const,
    sourceIDs: [{ type: 'threads.thread' as const, id: desk.inboxID }],
  };

  const assistant = buildAssistantMemory(ctx, desk);

  await assistant.act('memory.remember', { ...remember, text: 'Likes tea', gist: 'their tea' });

  await assistant.act('memory.remember', {
    ...remember,
    text: 'Name is Robin',
    gist: 'their name',
    isSystem: true,
  });

  await ctx.host
    .capability(juniper, ['memory.remember'], {
      cause: desk.cause,
    })
    .act('memory.remember', { ...remember, text: 'Grows kale', gist: 'their kale' });

  const plot = await ctx.openDesk();

  await ctx.you.act('conversation.add-agent', {
    threadID: plot.threadID,
    agentID: created.value.agentID,
  });

  await postTestMessage(ctx.you, { message: 'Good morning.' });

  const read = (name: string) => {
    const input = ctx.readInputOf(name);

    return {
      tea: input.includes('their tea'),
      name: input.includes('their name'),
      kale: input.includes('their kale'),
    };
  };

  await waitFor(() => {
    expect([
      ctx.countRequestsFor('You are Juniper'),
      ctx.countRequestsFor('You are the assistant'),
    ]).toSatisfyAll((count) => count > 0);
  });

  expect({
    juniper: read('You are Juniper'),
    assistant: read('You are the assistant'),
  }).toStrictEqual({
    juniper: { tea: false, name: true, kale: true },
    assistant: { tea: true, name: true, kale: false },
  });
});

test('it puts no memory index or news in front of an agent with memory off', async () => {
  const ctx = await setupTest('2027-05-08T00:00:00Z');
  const desk = await ctx.openDesk();
  const listed = await ctx.you.act('agents.list', {});

  invariant(listed.kind === 'done', 'the agents were listed');

  const original = listed.value.agents.find(
    (agent) => agent.agentID === listed.value.defaultAgentID,
  );

  invariant(original !== undefined, 'the original agent is registered');

  await ctx.you.act('agents.edit', { agentID: original.agentID, memory: false });

  const remember = {
    topic: 'people',
    subject: 'owner' as const,
    sourceIDs: [{ type: 'threads.thread' as const, id: desk.inboxID }],
    isSystem: true,
  };

  const assistant = buildAssistantMemory(ctx, desk);

  await assistant.act('memory.remember', { ...remember, text: 'Likes tea', gist: 'their tea' });
  await ctx.post('Good morning.', 'Australia/Sydney');
  await assistant.act('memory.remember', { ...remember, text: 'Grows kale', gist: 'their kale' });
  await ctx.post('Good evening.', 'Australia/Sydney');

  const requests = ctx.readRequests().join('\n');

  expect({
    index: requests.includes('memory-index'),
    tea: requests.includes('their tea'),
    kale: requests.includes('their kale'),
  }).toStrictEqual({ index: false, tea: false, kale: false });
});

test('it tells an agent with memory off what its memory tools let it do', async () => {
  const ctx = await setupTest('2027-05-08T00:00:00Z');
  const listed = await ctx.you.act('agents.list', {});

  invariant(listed.kind === 'done', 'the agents were listed');

  const original = listed.value.agents.find(
    (agent) => agent.agentID === listed.value.defaultAgentID,
  );

  invariant(original !== undefined, 'the original agent is registered');

  await ctx.you.act('agents.edit', { agentID: original.agentID, memory: false });
  await ctx.post('Good morning.', 'Australia/Sydney');

  expect(ctx.readSystem()).toContain('You can read and write memory.');
});

test('it tells an agent that was added to the conversation what changed in memory outside it', async () => {
  // the assistant answers each message, which wakes Juniper, whose silence ends the exchange
  const answer = { text: 'Noted.' };
  const silent = { toolUses: [{ name: 'turn_end_silently', input: {} }] };

  const ctx = await setupTest('2027-05-08T00:00:00Z', [answer, answer, silent, answer, silent]);
  const desk = await ctx.openDesk();
  const created = await ctx.you.act('agents.create', { name: 'Juniper', memory: true });

  invariant(created.kind === 'done', () => JSON.stringify(created));

  await ctx.you.act('conversation.add-agent', {
    threadID: desk.threadID,
    agentID: created.value.agentID,
  });

  await postTestMessage(ctx.you, { message: 'Good morning.' });

  await waitFor(() => {
    expect([
      ctx.countRequestsFor('You are Juniper'),
      ctx.countRequestsFor('You are the assistant'),
    ]).toStrictEqual([1, 2]);
  });

  await buildAssistantMemory(ctx, desk).act('memory.remember', {
    text: 'Grows kale',
    gist: 'their kale',
    topic: 'people',
    subject: 'owner',
    sourceIDs: [{ type: 'threads.thread', id: desk.inboxID }],
    isSystem: true,
  });

  await postTestMessage(ctx.you, { message: 'Good evening.' });

  await waitFor(() => {
    expect(ctx.readInputOf('You are Juniper')).toContain('Memory changed outside');
  });
});

test.each(['memory_remember', 'memory_retire'])(
  'it tells an agent with memory off and %s alone that it can write memory',
  async (tool) => {
    const ctx = await setupTest('2027-05-08T00:00:00Z');
    const listed = await ctx.you.act('agents.list', {});

    invariant(listed.kind === 'done', 'the agents were listed');

    const original = listed.value.agents.find(
      (agent) => agent.agentID === listed.value.defaultAgentID,
    );

    invariant(original !== undefined, 'the original agent is registered');

    await ctx.you.act('agents.edit', {
      agentID: original.agentID,
      memory: false,
      tools: [tool],
    });

    await ctx.post('Good morning.', 'Australia/Sydney');

    expect(ctx.readSystem()).toContain('You can write memory.');
  },
);
