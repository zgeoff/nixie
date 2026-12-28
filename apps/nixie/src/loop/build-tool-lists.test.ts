import { expect, test } from 'bun:test';
import type { ModelRequest } from '@heynixie/agent';
import type { ScriptedToolUse } from '@heynixie/agent/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { startMCPHost } from '../mcp/test-utils/start-mcp-host.ts';
import { startStandInServer } from '../mcp/test-utils/start-stand-in-server.ts';
import { createTestStack } from '../test-utils/create-test-stack.ts';

async function setupTest() {
  // Bun runs cleanup in registration order, so the host must register before the server.
  const stack = createTestStack();

  const server = await startStandInServer({
    tools: [
      {
        listing: {
          name: 'count_trees',
          description: 'Counts the trees.',
          inputSchema: { type: 'object' },
          annotations: { readOnlyHint: true },
        },
        answer: () => ({ content: [{ type: 'text', text: 'twelve trees' }] }),
      },
      {
        listing: {
          name: 'fell_tree',
          description: 'Fells a tree.',
          inputSchema: { type: 'object' },
        },
        answer: () => ({ content: [{ type: 'text', text: 'felled' }] }),
      },
    ],
  });

  const host = await startMCPHost(stack, 'orchard', server);

  await waitFor(() => {
    expect(host.listTools()).toHaveLength(2);
  });

  const taskName = 'Audit the day';
  const isTask = (request: ModelRequest) => request.system.includes(taskName);

  // Only the main chat was sent the words, so every other request is of the check, its follow-up or its
  // task.
  const isCheck = (request: ModelRequest) =>
    !isTask(request) &&
    !request.messages.some(
      (message) => message.role === 'user' && message.text.includes('See to the orchard.'),
    );

  const isMain = (request: ModelRequest) => !isTask(request) && !isCheck(request);

  const waitForScript = () =>
    waitFor(() => {
      expect(host.countRepliesLeft()).toBe(0);
    });

  return {
    host,

    // Has the main chat start a check with the tools, which then uses one of them.
    runCheck: async (tools: readonly string[], use: ScriptedToolUse) => {
      host.script(
        {
          when: isMain,
          toolUses: [
            {
              name: 'threads_create',
              input: { message: 'Survey the orchard.', tools: [...tools], returnOn: 'none' },
            },
          ],
        },
        { when: isCheck, toolUses: [use] },
        { when: isCheck, text: 'I counted.' },
        { when: isMain, text: 'I started a check.' },
      );

      await host.you.act('conversation.post', { text: 'See to the orchard.' });

      await waitForScript();

      const found = await host.you.act('conversation.find', { originThreadID: 'conversation' });

      invariant(found.kind === 'done', `the find ended ${found.kind}`);

      const [thread] = found.value.items;

      invariant(thread !== undefined, 'the check has a thread');

      return thread.threadID;
    },
    sendToCheck: async (threadID: string) => {
      host.script({ when: isCheck, text: 'Twelve still.' });

      await host.you.act('conversation.send', { threadID, message: 'And now?' });

      await waitForScript();
    },

    // Has a check on a model that loads its tools by search look for the server's tools.
    runSearchingCheck: async (tools: readonly string[]) => {
      await host.chooseSearchingModel();

      host.script(
        {
          when: isMain,
          toolUses: [{ name: 'tool_search', input: { query: 'threads_create' } }],
        },
        {
          when: isMain,
          toolUses: [
            {
              name: 'threads_create',
              input: { message: 'Survey the orchard.', tools: [...tools], returnOn: 'none' },
            },
          ],
        },
        {
          when: isCheck,
          toolUses: [{ name: 'tool_search', input: { query: 'orchard trees fell count' } }],
        },
        { when: isCheck, text: 'I looked.' },
        { when: isMain, text: 'I started a check.' },
      );

      await host.you.act('conversation.post', { text: 'See to the orchard.' });

      await waitForScript();
    },
    readLastWords: () => JSON.stringify(host.requests.findLast(isCheck)?.messages),
    scriptTask: () => {
      host.script({ when: isTask, text: 'All is well.' });
    },
    isCheck,
    isTask,

    // The server's tools that each of these requests was offered, one request after another.
    listOffered: (when: (request: ModelRequest) => boolean) =>
      host.requests
        .filter(when)
        .map((request) =>
          request.tools.map((tool) => tool.name).filter((name) => name.startsWith('orchard_')),
        ),
    readResults: () =>
      host.requests
        .findLast(isCheck)
        ?.messages.flatMap((message) => (message.role === 'result' ? [message.text] : [])),
  };
}

test('it gives a check the one tool of a server that its list names, and its follow-ups too', async () => {
  const ctx = await setupTest();

  const threadID = await ctx.runCheck(['orchard_count_trees'], {
    name: 'orchard_count_trees',
    input: {},
  });

  const results = ctx.readResults();

  await ctx.sendToCheck(threadID);

  expect({ offered: ctx.listOffered(ctx.isCheck), results }).toStrictEqual({
    offered: [['orchard_count_trees'], ['orchard_count_trees'], ['orchard_count_trees']],
    results: [expect.stringContaining('twelve trees')],
  });
});

test('it gives a task that a check starts no other tool of the server', async () => {
  const ctx = await setupTest();

  ctx.scriptTask();

  await ctx.runCheck(['orchard_count_trees', 'tasks_create'], {
    name: 'tasks_create',
    input: { name: 'Audit the day', brief: 'Say how it went.' },
  });

  expect(ctx.listOffered(ctx.isTask)).toStrictEqual([['orchard_count_trees']]);
});

test('it finds a check only the tools that its list names', async () => {
  const ctx = await setupTest();

  await ctx.runSearchingCheck(['orchard_count_trees', 'notebook_find']);

  const words = ctx.readLastWords();

  expect({
    isNamedFound: words.includes('orchard_count_trees'),
    isOtherFound: words.includes('orchard_fell_tree'),
  }).toStrictEqual({ isNamedFound: true, isOtherFound: false });
});
