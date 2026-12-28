import { expect, test } from 'bun:test';
import { startThreadHost } from '../test-utils/start-thread-host.ts';

function setupTest() {
  return startThreadHost();
}

test('it lets an agent read only the runner record of its own participant', async () => {
  const ctx = await setupTest();

  ctx.scriptCheck({ text: 'Done.' }, { text: 'Done.' });

  await ctx.createThread('Count the pears.');
  await ctx.createThread('Count the figs.');
  await ctx.settle();

  const [first = '', second = ''] = [...new Set(ctx.inboxes.map((inbox) => inbox.inboxID))];
  const agent = { actorID: 'assistant', cause: [{ type: 'threads.thread', id: first }] };
  const chat = { actorID: 'assistant', cause: [{ type: 'threads.thread', id: 'conversation' }] };
  const you = { actorID: 'owner', cause: [] };

  const readable = {
    own: await ctx.canReadRecord(agent, first),
    other: await ctx.canReadRecord(agent, second),
    main: await ctx.canReadRecord(agent, 'conversation'),
    fromChat: await ctx.canReadRecord(chat, first),
    yours: await ctx.canReadRecord(you, first),
    missing: await ctx.canReadRecord(you, 'conversation-inbox/none'),
  };

  expect(readable).toStrictEqual({
    own: true,
    other: false,
    main: false,
    fromChat: false,
    yours: true,
    missing: false,
  });
});

test('it names no inbox it does not know', async () => {
  const ctx = await setupTest();
  const known = await ctx.readInbox('conversation');
  const unknown = await ctx.readInbox('conversation-inbox/none');

  expect({ known, unknown }).toMatchObject({
    known: { kind: 'main', agentID: 'agent-original', assignmentID: null },
    unknown: null,
  });
});
