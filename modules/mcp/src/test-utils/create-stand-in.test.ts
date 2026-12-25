import { expect, test } from 'bun:test';
import { createStandIn } from './create-stand-in.ts';

test('it counts a request with a wrong key and keeps it from the tools', async () => {
  const server = createStandIn({ key: 'pear-pear-pear-pear', tools: [] });

  const reply = await server.answerRequest(
    new Request('https://orchard.example/mcp', {
      method: 'POST',
      headers: { authorization: 'Bearer plum-plum-plum' },
    }),
  );

  expect({
    status: reply.status,
    refused: server.countRefused(),
    requests: server.requests,
  }).toStrictEqual({ status: 401, refused: 1, requests: [] });
});

test('it answers a call as an event stream, after a notice, with escapes in its text', async () => {
  const server = createStandIn({
    key: 'pear-pear-pear-pear',
    tools: [
      {
        listing: { name: 'prune', inputSchema: { type: 'object' } },
        answer: (call) => ({ content: [{ type: 'text', text: JSON.stringify(call.input) }] }),
      },
    ],
  });

  const reply = await server.answerRequest(
    new Request('https://orchard.example/mcp', {
      method: 'POST',
      headers: {
        authorization: 'Bearer pear-pear-pear-pear',
        'mcp-method': 'tools/call',
        'mcp-name': 'prune',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'prune', arguments: { tree: 'pear' } },
      }),
    }),
  );

  const text = await reply.text();

  const events = text
    .split('\n')
    .filter((line) => line.startsWith('data: '))
    .map((line): unknown => JSON.parse(line.slice('data: '.length)));

  expect({ events, isPlain: text.includes('pear') }).toStrictEqual({
    events: [
      { jsonrpc: '2.0', method: 'notifications/message', params: {} },
      { jsonrpc: '2.0', id: 1, result: { content: [{ type: 'text', text: '{"tree":"pear"}' }] } },
    ],
    isPlain: false,
  });
});
