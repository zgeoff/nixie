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
    known: { kind: 'chat', agentID: 'agent-original', assignmentID: null },
    unknown: null,
  });
});

test('it keeps the scope of an inbox for the work it delegated', async () => {
  const ctx = await setupTest();

  ctx.scriptCheck({ text: 'Done.' });

  await ctx.createThread('Count the pears.');
  await ctx.settle();

  const inboxID = ctx.inboxes[0]?.inboxID ?? '';
  const task = { type: 'threads.thread', id: 'task-1' };
  const own = { actorID: 'assistant', cause: [task] };
  const delegated = { actorID: 'assistant', cause: [{ ...task, id: inboxID }, task] };

  const readable = {
    ownOriginal: await ctx.canReadRecord(own, 'conversation'),
    ownCheck: await ctx.canReadRecord(own, inboxID),
    delegatedOriginal: await ctx.canReadRecord(delegated, 'conversation'),
    delegatedCheck: await ctx.canReadRecord(delegated, inboxID),
  };

  expect(readable).toStrictEqual({
    ownOriginal: true,
    ownCheck: false,
    delegatedOriginal: false,
    delegatedCheck: true,
  });
});

test('it keeps the record of the work before from a follow-up', async () => {
  const ctx = await setupTest();

  ctx.scriptCheck({ text: 'Done.' });
  ctx.scriptChat({ text: 'As before.' });

  const created = await ctx.createThread('Count the pears.');

  await ctx.settle();
  await ctx.send(created.threadID, 'And now?');
  await ctx.settle();

  const [first = '', followUp = ''] = [...new Set(ctx.inboxes.map((inbox) => inbox.inboxID))];
  const later = { actorID: 'assistant', cause: [{ type: 'threads.thread', id: followUp }] };
  const yours = { actorID: 'owner', cause: [{ type: 'threads.thread', id: followUp }] };

  const readable = {
    own: await ctx.canReadRecord(later, followUp),
    before: await ctx.canReadRecord(later, first),

    // Your own ID on work that runs in a thread gives it nothing more.
    underYourID: await ctx.canReadRecord(yours, first),
  };

  expect(readable).toStrictEqual({ own: true, before: false, underYourID: false });
});
