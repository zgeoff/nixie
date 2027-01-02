import { expect, test } from 'bun:test';
import { field } from '@heynixie/kernel';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { CONVERSATION_THREAD_ID } from '../../constants.ts';
import { schemas } from '../../ordinary/schemas.ts';
import { pickDoneValue } from '../../test-utils/pick-done-value.ts';
import { startTalkHost } from '../../test-utils/start-talk-host.ts';

async function setupTest() {
  const retired = new Set<string>();

  const host = await startTalkHost({
    ordinary: {
      isUser: (id) => id === 'owner',
      initialAgentID: 'shed-agent',
      readAgentID: () => Promise.resolve('shed-agent'),
      readAgentName: (_wired, agentID) => {
        const name = retired.has(agentID) ? null : 'Forest';

        return Promise.resolve(name);
      },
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
    retired,
    original: schemas.threadIDInput.parse(CONVERSATION_THREAD_ID),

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
    read: async (threadID: ReturnType<typeof schemas.threadIDInput.parse>) => {
      const read = await host.you().act('conversation.read-thread', { threadID });

      return pickDoneValue(read);
    },

    // The inbox of each agent that was started fresh, in ID order.
    readCleared: async () => {
      const log = await host.readOpenedLog();

      return log
        .filter((event) => event.envelope.kind === 'agent.cleared')
        .map((event) => event.envelope.subject.id)
        .toSorted();
    },
  };
}

test('it starts the agents of the named thread fresh, and leaves the conversation alone', async () => {
  const ctx = await setupTest();
  const threadID = await ctx.openThread();

  await ctx.addAgent(threadID);

  const started = await ctx.you().act('conversation.start-fresh', { threadID });
  const page = await ctx.read(threadID);
  const original = await ctx.read(ctx.original);

  expect({
    started: started.kind,
    cleared: await ctx.readCleared(),
    lines: page.messages.filter((message) => message.state === 'fresh-start').length,
    originalLines: original.messages.filter((message) => message.state === 'fresh-start').length,
  }).toStrictEqual({
    started: 'done',
    cleared: page.thread.participants.map((participant) => participant.inboxID).toSorted(),
    lines: 1,
    originalLines: 0,
  });
});

test('it keeps the one line after the agent whose inbox holds it leaves', async () => {
  const ctx = await setupTest();
  const threadID = await ctx.openThread();

  await ctx.addAgent(threadID);
  await ctx.you().act('conversation.start-fresh', { threadID });

  const log = await ctx.readOpenedLog();

  const line = log.find((event) => event.envelope.clear['type'] === 'conversation.startedFresh');

  const before = await ctx.read(threadID);

  const holder = before.thread.participants.find(
    (participant) => participant.inboxID === line?.envelope.clear['threadID'],
  );

  invariant(holder !== undefined, 'one agent of the thread holds the line');

  const removed = await ctx.you().act('conversation.remove-agent', {
    threadID,
    membershipID: field.id('conversation.membership').parse(holder.membershipID),
  });

  const after = await ctx.read(threadID);

  expect({
    removed: removed.kind,
    lines: after.messages.filter((message) => message.state === 'fresh-start').length,
  }).toStrictEqual({ removed: 'done', lines: 1 });
});

test('it refuses to start a thread that nixie has none of', async () => {
  const ctx = await setupTest();

  const result = await ctx.you().act('conversation.start-fresh', {
    threadID: schemas.threadIDInput.parse('cth_none'),
  });

  expect(result).toMatchObject({ kind: 'refused', refusal: { kind: 'unknown-thread' } });
});

test('it refuses to start a thread whose agents are all retired', async () => {
  const ctx = await setupTest();
  const threadID = await ctx.openThread();

  ctx.retired.add('shed-agent');

  const result = await ctx.you().act('conversation.start-fresh', { threadID });

  expect(result).toMatchObject({ kind: 'refused', refusal: { kind: 'agent-left' } });
});
