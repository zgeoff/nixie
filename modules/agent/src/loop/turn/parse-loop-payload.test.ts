import { expect, test } from 'bun:test';
import { UnreadableEventError } from '@heynixie/kernel';
import { parseLoopPayload } from './parse-loop-payload.ts';

test.each([
  ['agent.wake', { text: 'Nothing came for a while.' }],
  ['agent.input', { text: 'Water the beans.' }],
  [
    'agent.input',
    {
      text: 'Water the beans.',
      from: 'owner',
      sender: 'Ida',
      zone: 'Europe/London',
      session: 'the shed tablet',
      writtenAtMs: 900,
      pasted: [{ start: 0, end: 5, source: 'pasted' }],
    },
  ],
  [
    'agent.context',
    {
      blocks: [
        { title: 'Beds', text: 'Two beds.' },
        { title: 'Notes', text: 'None.', opensAs: 'notes' },
      ],
    },
  ],
  [
    'agent.opened',
    {
      system: 'You look after a garden.',
      tools: [
        {
          name: 'dig',
          description: 'Digs a bed.',
          inputSchema: { type: 'object', properties: { depthCm: { type: 'number' } } },
        },
      ],
      status: ['It is spring.'],
      groups: [
        { name: 'garden', about: 'the beds.', isFromOutside: false, waiting: ['garden_dig'] },
      ],
    },
  ],
  ['agent.heads-up', { text: 'The transcript is nearly full.' }],
  [
    'agent.message',
    {
      message: {
        role: 'assistant',
        content: [
          { type: 'reasoning', text: 'Beans need water.', signature: 's-1' },
          { type: 'reasoning', text: '', signature: 's-2', isRedacted: true },
          { type: 'text', text: 'I will dig.', signature: 's-3' },
          { type: 'tool-use', id: 'u-1', name: 'dig', input: {}, signature: 's-4' },
        ],
        source: { provider: 'greenhouse', api: 'chat', model: 'fern' },
      },
    },
  ],
  ['agent.tool-use-input', { input: { depthCm: 4, tools: ['spade'] } }],
  ['agent.tool-use-ended', { text: 'The bed is dug.', isError: false }],
  ['agent.request-ended', { detail: 'the shed is full' }],
  ['agent.compacted', { summary: 'The beans were watered.' }],
  [
    'agent.renewed',
    {
      messages: [
        { from: 'owner', atMs: 900, text: 'Water the beans.', shortID: 'k3f9', zone: 'UTC' },
        { from: 'owner', atMs: 920, text: 'And the peas.', isSpoken: true },
        { from: 'sender', atMs: 950, text: 'Rain.', messageType: 'weather', blockID: 'b-1' },
        {
          atMs: 955,
          text: 'The bean bed.',
          pasted: [{ start: 4, end: 8, source: 'dropped' }],
          files: [{ fileID: 'f-1', mediaType: 'image/png', bytes: 90 }],
        },
      ],
      news: [
        {
          atMs: 960,
          text: 'The gate opened.',
          isLiveOnly: false,
        },
      ],
    },
  ],
  [
    'agent.news',
    { tools: ['dig'], items: [{ atMs: 960, text: 'nixie was off.', isLiveOnly: true }] },
  ],
  ['agent.task-state', { text: 'The dig was cut off.' }],
] as const)('it reads %s with %o', (kind, payload) => {
  const parsed: unknown = parseLoopPayload(kind, payload);

  expect(parsed).toStrictEqual(payload);
});

test('it reads earlier news and renewals without carrying their source into the next turn', () => {
  const item = { atMs: 960, text: 'The gate opened.', isLiveOnly: false };
  const legacy = { ...item, source: { type: 'threads.message', id: 'm-1' } };

  expect(parseLoopPayload('agent.news', { tools: [], items: [legacy] })).toStrictEqual({
    tools: [],
    items: [item],
  });

  expect(parseLoopPayload('agent.renewed', { messages: [], news: [legacy] })).toStrictEqual({
    messages: [],
    news: [item],
  });
});

test('it drops a field it does not know, and keeps the whole of a tool use input', () => {
  const answer = parseLoopPayload('agent.message', {
    message: {
      role: 'assistant',
      content: [{ type: 'tool-use', id: 'u-1', name: 'dig', input: { stale: true }, stale: true }],
      source: { provider: 'greenhouse', api: 'chat', model: 'fern', stale: true },
      stale: true,
    },
    stale: true,
  });

  expect(answer).toStrictEqual({
    message: {
      role: 'assistant',
      content: [{ type: 'tool-use', id: 'u-1', name: 'dig', input: { stale: true } }],
      source: { provider: 'greenhouse', api: 'chat', model: 'fern' },
    },
  });
});

test('it leaves out an item of a list that it cannot read, and keeps the rest', () => {
  const renewed = parseLoopPayload('agent.renewed', {
    messages: [{ text: 7 }, { atMs: 900, text: 'Water the beans.' }],
  });

  expect(renewed).toStrictEqual({ messages: [{ atMs: 900, text: 'Water the beans.' }] });
});

test.each([
  ['agent.wake', {}, 'text'],
  ['agent.input', { text: 7 }, 'text'],
  ['agent.context', {}, 'blocks'],
  ['agent.opened', { system: 'You dig.', tools: [{ name: 'dig' }] }, 'tools.0.description'],
  ['agent.heads-up', {}, 'text'],
  ['agent.message', { message: { role: 'assistant', content: [] } }, 'message.source'],
  ['agent.tool-use-input', { input: [] }, 'input'],
  ['agent.tool-use-ended', { isError: true }, 'text'],
  ['agent.request-ended', {}, 'detail'],
  ['agent.compacted', {}, 'summary'],
  ['agent.renewed', {}, 'messages'],
  ['agent.news', { items: [] }, 'tools'],
  ['agent.task-state', null, 'content'],
] as const)('it refuses %s with %o, and names the field', (kind, payload, field) => {
  expect(() => parseLoopPayload(kind, payload)).toThrowWithMessage(
    UnreadableEventError,
    `${kind} has no usable ${field}`,
  );
});

test('it keeps the messages of a renewal whose news can not be read', () => {
  const messages = [{ atMs: 900, text: 'Water the beans.' }];

  expect(parseLoopPayload('agent.renewed', { messages, news: 7 }).messages).toStrictEqual(messages);
});

test('it keeps the prompt and tools of an opening whose status can not be read', () => {
  const opened = { system: 'You dig.', tools: [], groups: [] };

  expect(parseLoopPayload('agent.opened', { ...opened, status: 7 })).toStrictEqual({
    ...opened,
    status: [],
  });
});
