import { expect, test } from 'bun:test';
import { startThreadHost } from '../test-utils/start-thread-host.ts';

// The binding the host reads, which a test takes away or swaps.
async function setupTest() {
  const binding: { agentID: string | null } = { agentID: 'agent-original' };

  const host = await startThreadHost({
    readAgentID: () => Promise.resolve(binding.agentID),
  });

  return { ...host, binding };
}

test("it gives each inbox the registry's agent ID, and no actor ID", async () => {
  const ctx = await setupTest();

  ctx.scriptCheck({ text: 'Done.' });

  await ctx.createThread('Count the pears.');
  await ctx.settle();

  const [check] = ctx.inboxes;

  const main = await ctx.readInbox('conversation');

  expect({ main: main?.agentID, check: check?.agentID }).toStrictEqual({
    main: 'agent-original',
    check: 'agent-original',
  });
});

test.each<[string, string | null]>([
  ['has no binding', null],
  ['is bound as another agent', 'agent-other'],
])('it lets an agent reach nothing when its work %s', async (_name, agentID) => {
  const ctx = await setupTest();

  ctx.scriptCheck({ text: 'The code is 4417.' });

  const created = await ctx.createThread('Keep the gate code.');

  await ctx.settle();

  const inboxID = ctx.inboxes[0]?.inboxID ?? '';

  ctx.binding.agentID = agentID;

  const agent = ctx.agentAt(inboxID);
  const asked = { actorID: 'assistant', cause: [{ type: 'threads.thread', id: inboxID }] };

  const reached = {
    inbox: await ctx.readInbox(inboxID),
    record: await ctx.canReadRecord(asked, inboxID),
    history: await agent.act('conversation.history', { threadID: created.threadID }),
    list: await agent.act('conversation.find', {}),
    main: await agent.act('conversation.read', {}),
    started: await agent.act('conversation.create', { message: 'Go on.' }),
    forgotten: await agent.act('conversation.forget', { messageID: created.startMessageID }),
  };

  expect(reached).toMatchObject({
    inbox: null,
    record: false,
    history: { kind: 'refused', refusal: { kind: 'not-found' } },
    list: { kind: 'done', value: { items: [] } },
    main: { kind: 'done', value: [] },
    started: { kind: 'refused', refusal: { kind: 'unavailable' } },
    forgotten: { kind: 'refused', refusal: { kind: 'not-found' } },
  });
});

test('it starts and takes no work with no binding, and still shows you what was said', async () => {
  const ctx = await setupTest();

  ctx.scriptCheck({ text: 'Twelve.' });

  const created = await ctx.createThread('Count the pears.');

  await ctx.settle();

  ctx.binding.agentID = null;

  const you = ctx.you();

  const asked = {
    main: await ctx.readInbox('conversation'),
    started: await you.act('conversation.create', { message: 'Count the figs.' }),
    sent: await you.act('conversation.send', { threadID: created.threadID, message: 'Again.' }),
    page: await ctx.readThread(created.threadID),
  };

  expect(asked).toMatchObject({
    main: null,
    started: { kind: 'refused', refusal: { kind: 'unavailable' } },
    sent: { kind: 'refused', refusal: { kind: 'unavailable' } },
    page: { state: 'finished', items: [{ text: 'Count the pears.' }, { text: 'Twelve.' }] },
  });
});

test("it lets an action outside every thread forget no message of another thread's", async () => {
  const ctx = await setupTest();

  ctx.scriptCheck({ text: 'Twelve.' });

  const created = await ctx.createThread('Count the pears.');

  await ctx.settle();

  // A thread the conversation does not know, such as a task's.
  const forgotten = await ctx
    .agentAt('task-1')
    .act('conversation.forget', { messageID: created.startMessageID });

  expect(forgotten).toMatchObject({ kind: 'refused', refusal: { kind: 'not-found' } });
});

test('it denies the original inbox once another agent answers than the first open recorded', async () => {
  const ctx = await setupTest();

  ctx.binding.agentID = 'agent-other';

  const original = await ctx.readInbox('conversation');

  expect(original).toBeNull();
});

test('it refuses your message with no binding, and asks no model', async () => {
  const ctx = await setupTest();

  ctx.binding.agentID = null;

  const posted = await ctx.you().act('conversation.post', { text: 'Are you there?' });
  const retried = await ctx.you().act('conversation.retry', {});

  await ctx.settle();

  expect({ posted, retried, requests: ctx.requests.length }).toMatchObject({
    posted: { kind: 'refused', refusal: { kind: 'unavailable' } },
    retried: { kind: 'refused', refusal: { kind: 'unavailable' } },
    requests: 0,
  });
});

test('it asks no model when a result wakes a chat whose binding is gone', async () => {
  const ctx = await setupTest();

  const entered = Promise.withResolvers<void>();
  const held = Promise.withResolvers<void>();

  ctx.scriptMain(
    { toolUses: [{ name: 'threads_create', input: { message: 'Count the pears.' } }] },
    { text: 'I am on it.' },
  );

  ctx.scriptCheck({
    text: 'Twelve pears.',
    gate: held.promise,
    when: () => {
      entered.resolve();

      return true;
    },
  });

  await ctx.post('How many pears are there?');

  await entered.promise;

  await ctx.settle();

  const before = ctx.requests.length;

  ctx.binding.agentID = null;

  held.resolve();

  await ctx.settle();

  expect(ctx.requests.length - before).toBe(0);
});
