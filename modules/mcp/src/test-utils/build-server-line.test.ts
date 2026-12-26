import { expect, test } from 'bun:test';
import { buildServerLine } from './build-server-line.ts';

test('it answers with each reply in turn, keeps each body, gives its ID back, and rejects past the last', async () => {
  const server = buildServerLine([new Response('one'), { result: { trees: 2 } }]);
  const network = server.line.network;

  const first = await network.fetch(server.line.url, { body: '{"row":1}' });
  const second = await network.fetch(server.line.url, { body: '{"id":7}' });
  const text = await first.text();
  const reply: unknown = await second.json();

  await expect(network.fetch(server.line.url)).rejects.toThrow('no reply left');

  expect({ text, reply, sent: server.sent }).toStrictEqual({
    text: 'one',
    reply: { jsonrpc: '2.0', id: 7, result: { trees: 2 } },
    sent: [{ row: 1 }, { id: 7 }, null],
  });
});
