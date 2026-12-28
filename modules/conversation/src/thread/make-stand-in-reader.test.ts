import { expect, test } from 'bun:test';
import { startThreadHost } from '../test-utils/start-thread-host.ts';
import { makeStandInReader } from './make-stand-in-reader.ts';

// A host whose inboxes the reader can be asked about, as a registry that names this agent binds them.
async function setupTest() {
  const host = await startThreadHost();

  return {
    ...host,
    readStandIn: (inboxID: string, agentID: string | null) =>
      host.writeAsFeature((tx) =>
        makeStandInReader({ readAgentID: () => Promise.resolve(agentID) })(tx, inboxID),
      ),
  };
}

test('it keeps your name from blind work, and from no other', async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'Fine by me.' });

  await ctx.you().act('conversation.create', { message: 'Judge this.', blind: true });
  await ctx.settle();

  const blindID = ctx.requests.at(-1)?.cacheKey ?? '';

  ctx.scriptCheck({ text: 'Twelve.' });

  await ctx.createThread('Count the pears.');
  await ctx.settle();

  const checkID = ctx.inboxes[0]?.inboxID ?? '';

  const names = {
    blind: await ctx.readStandIn(blindID, 'agent-original'),
    check: await ctx.readStandIn(checkID, 'agent-original'),
    main: await ctx.readStandIn('conversation', 'agent-original'),
  };

  expect(names).toStrictEqual({ blind: 'your human', check: null, main: null });
});

test.each<[string, string | null]>([
  ['has no binding', null],
  ['is bound as another agent', 'agent-other'],
])('it keeps your name from a check whose work %s', async (_name, agentID) => {
  const ctx = await setupTest();

  ctx.scriptCheck({ text: 'Twelve.' });

  await ctx.createThread('Count the pears.');
  await ctx.settle();

  const name = await ctx.readStandIn(ctx.inboxes[0]?.inboxID ?? '', agentID);

  expect(name).toBe('your human');
});

test('it keeps your name from the main chat while that has no binding', async () => {
  const ctx = await setupTest();
  const name = await ctx.readStandIn('conversation', null);

  expect(name).toBe('your human');
});

test('it keeps your name from an inbox that does not exist', async () => {
  const ctx = await setupTest();
  const name = await ctx.readStandIn('conversation-inbox/gone', 'agent-original');

  expect(name).toBe('your human');
});
