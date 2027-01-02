import { expect, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { schemas } from '../../ordinary/schemas.ts';
import { pickDoneValue } from '../../test-utils/pick-done-value.ts';
import { startTalkHost } from '../../test-utils/start-talk-host.ts';

async function setupTest() {
  const host = await startTalkHost({
    ordinary: {
      isUser: (id) => id === 'owner',
      initialAgentID: 'shed-agent',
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

      const threadID = schemas.threadIDInput.parse(pickDoneValue(opened).threadID);

      const read = await host.you().act('conversation.read-thread', { threadID });

      const [participant] = pickDoneValue(read).thread.participants;

      invariant(participant !== undefined, 'the thread has its agent');

      await waitFor(async () => {
        const turns = await host.readTurns(participant.inboxID);

        expect(turns).toMatchObject([{ outcome: 'finished' }]);
      });

      return threadID;
    },
    addAgent: async (threadID: ReturnType<typeof schemas.threadIDInput.parse>) => {
      await host.you().act('conversation.add-agent', { threadID, agentID: 'orchard-agent' });
    },

    // Posts a message that the model refuses each agent of the thread, so each one's turn fails.
    failTurns: async (threadID: ReturnType<typeof schemas.threadIDInput.parse>) => {
      const read = await host.you().act('conversation.read-thread', { threadID });

      const participants = pickDoneValue(read).thread.participants;
      const refused = { fail: { error: 'invalid_request', detail: 'body rejected' } } as const;

      host.script(...participants.map(() => refused));

      await host.you().act('conversation.post-thread', { threadID, message: 'Which part drips?' });

      await waitFor(async () => {
        const turns = await Promise.all(participants.map((each) => host.readTurns(each.inboxID)));

        expect(turns.map((each) => each.at(-1)?.outcome)).toStrictEqual(
          participants.map(() => 'failed'),
        );
      });
    },

    // The inbox that each retry so far went to.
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

    // How each turn of an agent of the thread ended, oldest first.
    readOutcomes: async (
      threadID: ReturnType<typeof schemas.threadIDInput.parse>,
      agentID: string,
    ) => {
      const read = await host.you().act('conversation.read-thread', { threadID });

      const participant = pickDoneValue(read).thread.participants.find(
        (each) => each.agentID === agentID,
      );

      invariant(participant !== undefined, 'the agent takes part');

      const turns = await host.readTurns(participant.inboxID);

      return turns.map((turn) => turn.outcome);
    },
  };
}

test('it retries the failed turn of the one agent of the named thread', async () => {
  const ctx = await setupTest();
  const threadID = await ctx.openThread();

  await ctx.failTurns(threadID);

  ctx.script({ text: 'Trying again.' });

  const retried = await ctx.you().act('conversation.retry', { threadID });

  await waitFor(async () => {
    const outcomes = await ctx.readOutcomes(threadID, 'shed-agent');

    expect(outcomes).toStrictEqual(['finished', 'failed', 'finished']);
  });

  expect(retried.kind).toBe('done');
});

test('it retries the failed turn of the named agent of a group, and no other', async () => {
  const ctx = await setupTest();
  const threadID = await ctx.openThread();

  await ctx.addAgent(threadID);
  await ctx.failTurns(threadID);

  ctx.script({ text: 'Trying again.' });

  const retried = await ctx.you().act('conversation.retry', { threadID, agentID: 'orchard-agent' });

  await waitFor(async () => {
    const outcomes = await ctx.readOutcomes(threadID, 'orchard-agent');

    expect(outcomes).toStrictEqual(['failed', 'finished']);
  });

  const read = await ctx.you().act('conversation.read-thread', { threadID });

  const named = pickDoneValue(read).thread.participants.find(
    (participant) => participant.agentID === 'orchard-agent',
  );

  invariant(named !== undefined, 'the named agent takes part');

  // The reply can wake the other agent in turn, so what tells them apart is where the retry went.
  expect({ retried: retried.kind, woken: await ctx.readRetried() }).toStrictEqual({
    retried: 'done',
    woken: [named.inboxID],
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
