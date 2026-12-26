import { expect, test } from 'bun:test';
import { readReply } from './read-reply.ts';

function setupTest() {
  return {
    reply: { jsonrpc: '2.0' as const, id: 1, result: { trees: 12 } },

    // A stream that stays open after its last chunk.
    openStream: (chunks: readonly string[]) => {
      const cancelled = { count: 0 };

      const body = new ReadableStream<Uint8Array>({
        start: (controller) => {
          for (const chunk of chunks) {
            controller.enqueue(new TextEncoder().encode(chunk));
          }
        },
        cancel: () => {
          cancelled.count += 1;
        },
      });

      const response = new Response(body, {
        headers: { 'content-type': 'Text/Event-Stream; charset=utf-8' },
      });

      return { response, cancelled };
    },
  };
}

test('it reads the reply from a stream that stays open, past a notice, and lets the stream go', async () => {
  const ctx = setupTest();

  const stream = ctx.openStream([
    ': hello\r\n\r\ndata: {"jsonrpc":"2.0","method":"notifications/progress"}\r',
    '\n\r\nevent: message\r\ndata: {"jsonrpc":"2.0","id":1,\r\nda',
    'ta: "result":{"trees":12}}\r\n\r\n',
  ]);

  const reply = await readReply(stream.response, 1);

  expect({ reply, cancelled: stream.cancelled }).toStrictEqual({
    reply: ctx.reply,
    cancelled: { count: 1 },
  });
});

test('it reads a stream that breaks its lines with a carriage return alone', async () => {
  const ctx = setupTest();
  const stream = ctx.openStream([`data: ${JSON.stringify(ctx.reply)}\r\r`]);

  const reply = await readReply(stream.response, 1);

  expect(reply).toStrictEqual(ctx.reply);
});

test.each([
  [
    'a request of the server with the same ID',
    '{"jsonrpc":"2.0","id":1,"method":"roots/list","result":{}}',
    'application/json',
  ],
  ['a reply to another request', '{"jsonrpc":"2.0","id":2,"result":{}}', 'application/json'],
  ['a body that is not JSON', 'twelve', 'application/json'],
  ['a page', '{"jsonrpc":"2.0","id":1,"result":{}}', 'text/html'],
  ['a stream that ends with no reply', 'data: {}\n\n', 'text/event-stream'],
])('it finds no reply in %s', async (_name, body, type) => {
  const response = new Response(body, { headers: { 'content-type': type } });

  const reply = await readReply(response, 1);

  expect(reply).toBeNull();
});
