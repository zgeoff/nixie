import { expect, test } from 'bun:test';
import { startTestMemoryStore, writeOwnerMessageRecord } from '@heynixie/memory/test-utils';
import { buildPolicyCall } from '@heynixie/policy/test-utils';
import invariant from 'tiny-invariant';
import { buildTestConversationTools } from './build-test-conversation-tools';
import { startTestServer } from './start-test-server';

async function setupTest() {
  return { server: await startTestServer() };
}

test('it returns the reply given from every web fetch', async () => {
  const ctx = await setupTest();

  const tools = buildTestConversationTools({
    kind: 'page',
    retryAfterMs: null,
    isGated: false,
    url: 'https://bread-notes.test/rye',
    status: 200,
    contentType: 'text/plain',
    text: 'Rye bread needs a long proof.',
    links: [],
    isTruncated: false,
    blocked: null,
  });

  const webFetch = tools
    .buildTools(ctx.server.context)
    .definitions.find((definition) => definition.name === 'web.fetch');

  invariant(webFetch);

  const outcome = await webFetch.run(
    {
      callID: 'call-1',
      tool: 'web.fetch',
      input: { url: 'https://other-site.test/' },
      toolUseID: null,
    },
    {
      callSequence: 1,
      run: {
        runID: 'run-1',
        thread: 'conversation',
        tools: ['web.fetch'],
        model: { model: 'claude-test-1', profile: 'chat-direct' },
      },
    },
  );

  expect(outcome).toStrictEqual({
    status: 'ok',
    result: {
      url: 'https://bread-notes.test/rye',
      status: 200,
      contentType: 'text/plain',
      page: expect.stringMatching(/^[a-z][\da-z]{9}$/u),
      part: 1,
      parts: 1,
      text: 'Rye bread needs a long proof.',
      isTruncated: false,
      blocked: null,
      isCached: false,
    },
  });
});

test('it lets a web fetch through the decision point', async () => {
  const ctx = await setupTest();

  const tools = buildTestConversationTools({ kind: 'failed', reason: 'no page', isGated: false });

  const outcome = await tools
    .buildTools(ctx.server.context)
    .decide(buildPolicyCall({ tool: 'web.fetch', toolList: ['web.fetch'] }));

  expect(outcome).toMatchObject({ decision: { outcome: 'allow' } });
});

test('it refuses a memory tool call before the store is set', async () => {
  const ctx = await setupTest();

  const tools = buildTestConversationTools({ kind: 'failed', reason: 'no page', isGated: false });

  const remember = tools
    .buildTools(ctx.server.context)
    .definitions.find((definition) => definition.name === 'memory.remember');

  invariant(remember);

  await expect(
    remember.run(
      {
        callID: 'call-1',
        tool: 'memory.remember',
        input: {
          text: 'Bakes rye bread on Sundays.',
          gist: 'rye bread',
          topic: 'food',
          eventIDs: ['#1'],
        },
        toolUseID: null,
      },
      {
        callSequence: 1,
        run: {
          runID: 'run-1',
          thread: 'conversation',
          tools: ['memory.remember'],
          model: { model: 'claude-test-1', profile: 'chat-direct' },
        },
      },
    ),
  ).rejects.toThrowWithMessage(Error, 'a tool call ran before the memory store started');
});

test('it runs a memory tool call on the store set', async () => {
  const ctx = await setupTest();
  const store = await startTestMemoryStore(ctx.server.context);

  const tools = buildTestConversationTools({ kind: 'failed', reason: 'no page', isGated: false });

  const remember = tools
    .buildTools(ctx.server.context)
    .definitions.find((definition) => definition.name === 'memory.remember');

  invariant(remember);

  tools.setStore(store);

  const asked = await writeOwnerMessageRecord(ctx.server.context.log, {
    thread: 'conversation',
    text: 'I bake rye bread on Sundays.',
    spans: [{ start: 0, end: 28, source: 'typed' }],
  });

  const outcome = await remember.run(
    {
      callID: 'call-1',
      tool: 'memory.remember',
      input: {
        text: 'Bakes rye bread on Sundays.',
        gist: 'rye bread',
        topic: 'food',
        eventIDs: [`#${String(asked)}`],
      },
      toolUseID: null,
    },
    {
      callSequence: 1,
      run: {
        runID: 'run-1',
        thread: 'conversation',
        tools: ['memory.remember'],
        model: { model: 'claude-test-1', profile: 'chat-direct' },
      },
    },
  );

  expect(outcome).toMatchObject({ status: 'ok', result: { status: 'applied' } });
});
