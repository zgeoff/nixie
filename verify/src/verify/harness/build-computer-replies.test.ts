import { expect, test } from 'bun:test';
import { buildComputerReplies } from './build-computer-replies';
import { isConversationTurn } from './build-scripted-replies';

test('it queues the screenshot, the click and the reply for the screen kind', () => {
  const replies = buildComputerReplies(
    { kind: 'screen', text: 'I clicked the middle.' },
    'http://pages.test:4000/',
  );

  expect(replies).toStrictEqual([
    {
      toolUse: { name: 'mcp__nixie__computer_screenshot', input: {} },
      when: isConversationTurn,
    },
    {
      toolUse: {
        name: 'mcp__nixie__computer_screen_click',
        input: { x: 640, y: 400, button: 'left' },
      },
      when: isConversationTurn,
    },
    { text: 'I clicked the middle.', when: isConversationTurn },
  ]);
});

test('it queues the navigate, the reload and the reply for the browser-navigate kind', () => {
  const replies = buildComputerReplies(
    { kind: 'browser-navigate', text: 'I went to the next page and reloaded it.' },
    'http://pages.test:4000/',
  );

  expect(replies).toStrictEqual([
    {
      toolUse: {
        name: 'mcp__nixie__computer_browser_navigate',
        input: { tab: 't1', url: 'http://pages.test:4000/next' },
      },
      when: isConversationTurn,
    },
    {
      toolUse: { name: 'mcp__nixie__computer_browser_reload', input: { tab: 't1' } },
      when: isConversationTurn,
    },
    { text: 'I went to the next page and reloaded it.', when: isConversationTurn },
  ]);
});

test('it queues a ps run and the reply for the shell-processes kind', () => {
  const replies = buildComputerReplies(
    { kind: 'shell-processes', text: 'I listed them.' },
    'http://pages.test:4000/',
  );

  expect(replies).toStrictEqual([
    {
      toolUse: { name: 'mcp__nixie__computer_run', input: { command: 'ps -e -o args=' } },
      when: isConversationTurn,
    },
    { text: 'I listed them.', when: isConversationTurn },
  ]);
});

test('it leaves the shell-processes replies to the conversation turn when the consent checker asks first', () => {
  const replies = buildComputerReplies(
    { kind: 'shell-processes', text: 'I listed them.' },
    'http://pages.test:4000/',
  );

  const checker = {
    tools: [{ name: 'StructuredOutput' }],
    messages: [{ role: 'user', content: 'Message 35:\nList the processes that your shell shows.' }],
  };

  const conversation = {
    tools: [{ name: 'ToolSearch' }],
    messages: [
      {
        role: 'system',
        content:
          'The following deferred tools are now available via ToolSearch:\nmcp__nixie__computer_run\nmcp__nixie__task_start\n',
      },
    ],
  };

  expect(replies.map((reply) => [reply.when?.(checker), reply.when?.(conversation)])).toStrictEqual(
    [
      [false, true],
      [false, true],
    ],
  );
});

test('it queues the 2 opens and the reply for the browser-two-tabs kind', () => {
  const replies = buildComputerReplies(
    { kind: 'browser-two-tabs', text: 'I opened 2 tabs.' },
    'http://pages.test:4000/',
  );

  expect(replies).toStrictEqual([
    {
      toolUse: {
        name: 'mcp__nixie__computer_browser_open',
        input: { url: 'http://pages.test:4000/' },
      },
      when: isConversationTurn,
    },
    {
      toolUse: {
        name: 'mcp__nixie__computer_browser_open',
        input: { url: 'http://pages.test:4000/next' },
      },
      when: isConversationTurn,
    },
    { text: 'I opened 2 tabs.', when: isConversationTurn },
  ]);
});

test('it queues the fetch, the open and the reply for the fetch-and-open kind', () => {
  const replies = buildComputerReplies(
    { kind: 'fetch-and-open', text: 'I fetched and opened it.' },
    'http://pages.test:4000/',
  );

  expect(replies).toStrictEqual([
    {
      toolUse: { name: 'mcp__nixie__web_fetch', input: { url: 'http://pages.test:4000/' } },
      when: isConversationTurn,
    },
    {
      toolUse: {
        name: 'mcp__nixie__computer_browser_open',
        input: { url: 'http://pages.test:4000/' },
      },
      when: isConversationTurn,
    },
    { text: 'I fetched and opened it.', when: isConversationTurn },
  ]);
});
