import { expect, test } from 'bun:test';
import { createKernelPorts } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { search } from '@heynixie/search';
import { buildFakeEncoderSession, buildFakeKeywordIndex } from '@heynixie/search/test-utils';
import { CONVERSATION_THREAD_ID } from '../constants.ts';
import { createTestConversation } from '../test-utils/create-test-conversation.ts';
import { pickDoneValue } from '../test-utils/pick-done-value.ts';
import { startTalkHost } from '../test-utils/start-talk-host.ts';
import { createConversation } from './create-conversation.ts';

// A distribution with threads, whose store holds nothing yet.
async function setupTest() {
  const kernelPorts = createKernelPorts();
  const assistant = { id: 'assistant', label: 'Assistant' };
  const defaultAgent: { id: string | null } = { id: 'first-agent' };

  const conversation = createTestConversation({
    capability: kernelPorts.capability,
    ownerID: 'owner',
    assistantID: assistant.id,
    ordinary: {
      isUser: (id) => id === 'owner',
      initialAgentID: () => Promise.resolve(defaultAgent.id),
      readAgentID: () => Promise.resolve(null),
      readAgentName: (_wired, agentID) => Promise.resolve(agentID),
      resolveAgent: () => Promise.resolve({ agentID: 'first-agent' }),
      scrubText: (text) => text,
      giveWithoutRecipients: () => Promise.resolve(null),
      stopMembershipTriggers: () => Promise.resolve([]),
      readMembershipTriggers: () => Promise.resolve([]),
    },
  });

  const searching = search.create({
    openKeywordIndex: buildFakeKeywordIndex,
    encoder: {
      id: 'test',
      open: () => Promise.resolve(buildFakeEncoderSession({ meanings: {} })),
    },
    report: () => {},
  });

  const host = await startTestHost({
    ports: kernelPorts,
    features: conversation.features,
    services: [...conversation.services, searching],
    actors: [{ id: 'owner', label: 'Owner' }, assistant],
  });

  const [feature] = conversation.features;

  return {
    defaultAgent,
    openInbox: () => host.write(feature, (tx) => conversation.openInbox(tx.wired)),
    adopt: () => host.write(feature, (tx) => conversation.adopt(tx.wired)),
    forget: (messageID: string) => host.capability().act('conversation.forget', { messageID }),
    listThreadIDs: async () => {
      const listed = await host.capability().act('conversation.list', {});

      return pickDoneValue(listed).items.map((item) => item.threadID);
    },
  };
}

test('it makes no thread where there is no conversation from before threads', async () => {
  const ctx = await setupTest();

  await ctx.adopt();

  const listed = await ctx.listThreadIDs();

  expect(listed).toStrictEqual([]);
});

test('it finds nothing to forget under an unknown ID where there is no conversation from before threads', async () => {
  const ctx = await setupTest();
  const forgotten = await ctx.forget('no-such-message');

  expect(forgotten).toMatchObject({ kind: 'refused', refusal: { kind: 'not-found' } });
});

test('it makes a thread of the conversation from before threads, once', async () => {
  const ctx = await setupTest();

  await ctx.openInbox();
  await ctx.adopt();
  await ctx.adopt();

  const listed = await ctx.listThreadIDs();

  expect(listed).toStrictEqual([CONVERSATION_THREAD_ID]);
});

test('it leaves the conversation from before threads alone while there is no default agent', async () => {
  const ctx = await setupTest();

  ctx.defaultAgent.id = null;

  await ctx.openInbox();
  await ctx.adopt();

  const listed = await ctx.listThreadIDs();

  expect(listed).toStrictEqual([]);
});

test('it makes a thread of the conversation from before threads at the next start that has a default agent', async () => {
  const ctx = await setupTest();

  ctx.defaultAgent.id = null;

  await ctx.openInbox();
  await ctx.adopt();

  ctx.defaultAgent.id = 'first-agent';

  await ctx.adopt();

  const listed = await ctx.listThreadIDs();

  expect(listed).toStrictEqual([CONVERSATION_THREAD_ID]);
});

test('it leaves posting and reading one conversation to a distribution without threads', () => {
  const chat = createConversation({
    readPrompt: () => Promise.resolve({ system: 'Answer briefly.' }),
    ownerName: 'Robin',
    readZone: () => Promise.resolve('UTC'),
    wordForUser: () => Promise.resolve(null),
    readToolUses: () => Promise.reject(new Error('no test here reads a tool use')),
  });

  expect({
    withThreads: ['conversation.post', 'conversation.read'].filter(
      (name) => name in chat.feature.operations,
    ),
    withoutThreads: ['conversation.post', 'conversation.read'].filter(
      (name) => name in chat.singleThreadFeature.operations,
    ),
  }).toStrictEqual({
    withThreads: [],
    withoutThreads: ['conversation.post', 'conversation.read'],
  });
});

test('it asks for a summary in the words that the distribution gives', async () => {
  const ctx = await startTalkHost({
    renderCompaction: (_wired, _threadID, summary) =>
      Promise.resolve(`Sum up the garden in ${String(summary.words)} words.`),
  });

  // Nearly the whole of the test model's window, so the next turn starts with a summary.
  ctx.script(
    {
      text: 'Hello.',
      usage: { inputTokens: 190_000, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 10 },
    },
    { text: 'They said hi.' },
    { text: 'Hello again.' },
  );

  await ctx.post('Hi.');
  await ctx.settle();
  await ctx.post('Hi again.');
  await ctx.settle();

  expect(JSON.stringify(ctx.requests[1]?.messages.at(-1))).toMatch(
    /Sum up the garden in \d+ words\./u,
  );
});
