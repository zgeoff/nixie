import { expect, test } from 'bun:test';
import { schemas } from '../../ordinary/schemas.ts';
import { pickDoneValue } from '../../test-utils/pick-done-value.ts';
import { startTalkHost } from '../../test-utils/start-talk-host.ts';

async function setupTest() {
  const host = await startTalkHost({
    ordinary: {
      userID: 'owner',
      originalAgentID: 'shed-agent',
      readAgentID: () => Promise.resolve('shed-agent'),
      readAgentName: () => Promise.resolve('Forest'),
      resolveAgent: (_wired, choice) =>
        Promise.resolve({ agentID: choice.agentID ?? 'shed-agent' }),
      scrubText: (text) => text,
      giveWithoutRecipients: () => Promise.resolve(null),
      stopMembershipTriggers: () => Promise.resolve([]),
      readMembershipTriggers: () => Promise.resolve([]),
      slots: 4,
    },
  });

  return {
    ...host,

    // Opens a second thread with one agent, whose turn on the first message the model answers.
    openThread: async () => {
      host.script({ text: 'Noted.' });

      const opened = await host.you().act('conversation.create-thread', {
        message: 'The gutter drips.',
        agentID: 'shed-agent',
      });

      await host.settle();

      return schemas.threadIDInput.parse(pickDoneValue(opened).threadID);
    },
    addAgent: async (threadID: ReturnType<typeof schemas.threadIDInput.parse>) => {
      await host.you().act('conversation.add-agent', { threadID, agentID: 'orchard-agent' });
    },
    read: async (threadID: ReturnType<typeof schemas.threadIDInput.parse>) => {
      const read = await host.you().act('conversation.read-thread', { threadID });

      return pickDoneValue(read);
    },

    // The inbox of each retry that was delivered.
    readRetried: async () => {
      const log = await host.readOpenedLog();

      return log
        .filter(
          (event) =>
            event.envelope.clear['type'] === 'conversation.retried' &&
            event.envelope.clear['threadID'] !== undefined,
        )
        .map((event) => event.envelope.clear['threadID']);
    },
  };
}

test('it retries the turn of the one agent of the named thread', async () => {
  const ctx = await setupTest();
  const threadID = await ctx.openThread();

  ctx.script({ text: 'Trying again.' });

  const retried = await ctx.you().act('conversation.retry', { threadID });

  await ctx.settle();

  const page = await ctx.read(threadID);

  expect({ retried: retried.kind, woken: await ctx.readRetried() }).toStrictEqual({
    retried: 'done',
    woken: page.thread.participants.map((participant) => participant.inboxID),
  });
});

test('it retries the turn of the named agent of a group', async () => {
  const ctx = await setupTest();
  const threadID = await ctx.openThread();

  await ctx.addAgent(threadID);

  ctx.script({ text: 'Trying again.' });

  const retried = await ctx.you().act('conversation.retry', { threadID, agentID: 'orchard-agent' });

  await ctx.settle();

  const page = await ctx.read(threadID);

  const named = page.thread.participants.find(
    (participant) => participant.agentID === 'orchard-agent',
  );

  expect({ retried: retried.kind, woken: await ctx.readRetried() }).toStrictEqual({
    retried: 'done',
    woken: [named?.inboxID],
  });
});

test('it says to name an agent to retry a group', async () => {
  const ctx = await setupTest();
  const threadID = await ctx.openThread();

  await ctx.addAgent(threadID);

  const result = await ctx.you().act('conversation.retry', { threadID });

  expect(result).toMatchObject({ kind: 'refused', refusal: { kind: 'several-agents' } });
});

test('it refuses to retry an agent that takes no part in the thread', async () => {
  const ctx = await setupTest();
  const threadID = await ctx.openThread();
  const result = await ctx.you().act('conversation.retry', { threadID, agentID: 'orchard-agent' });

  expect(result).toMatchObject({ kind: 'refused', refusal: { kind: 'agent-left' } });
});

test('it refuses to retry a thread that nixie has none of', async () => {
  const ctx = await setupTest();

  const result = await ctx.you().act('conversation.retry', {
    threadID: schemas.threadIDInput.parse('cth_none'),
  });

  expect(result).toMatchObject({ kind: 'refused', refusal: { kind: 'unknown-thread' } });
});
