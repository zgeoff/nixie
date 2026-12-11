import { expect, test } from 'bun:test';
import { buildEventTap } from './build-event-tap';

function setupTest() {
  const collected: unknown[] = [];

  const encoder = new TextEncoder();

  const tap = buildEventTap((data) => {
    collected.push(data);
  });

  return {
    collected,
    tap,
    readThroughTap: (chunks: readonly string[]) => {
      const source = new ReadableStream<Uint8Array>({
        start: (controller) => {
          for (const chunk of chunks) {
            controller.enqueue(encoder.encode(chunk));
          }

          controller.close();
        },
      });

      return new Response(source.pipeThrough(tap)).text();
    },
  };
}

test('it passes the bytes on and collects the data of each event, across chunks', async () => {
  const ctx = setupTest();

  const text = await ctx.readThroughTap([
    'event: message_start\ndata: {"type":"mess',
    'age_start"}\n\nevent: error\r\ndata: {"type":"error","code":"rate_limit_exceeded"}\r\n\r\n',
  ]);

  expect({ text, collected: ctx.collected }).toStrictEqual({
    text: 'event: message_start\ndata: {"type":"message_start"}\n\nevent: error\r\ndata: {"type":"error","code":"rate_limit_exceeded"}\r\n\r\n',
    collected: [{ type: 'message_start' }, { type: 'error', code: 'rate_limit_exceeded' }],
  });
});

test('it collects each event of a stream whose lines end in CR only', async () => {
  const ctx = setupTest();

  await ctx.readThroughTap([
    'event: response.created\rdata: {"type":"response.created"}\r\revent: error\rdata: {"type":"error"}\r\r',
  ]);

  expect(ctx.collected).toStrictEqual([{ type: 'response.created' }, { type: 'error' }]);
});

test('it reads a CRLF split across 2 chunks between 2 data lines as one line end', async () => {
  const ctx = setupTest();

  await ctx.readThroughTap(['data: {"type":\r', '\ndata: "error"}\r\n\r\n']);

  expect(ctx.collected).toStrictEqual([{ type: 'error' }]);
});

test('it collects an event as the CR at the end of its chunk ends it', async () => {
  const ctx = setupTest();

  const source = new TransformStream<Uint8Array, Uint8Array>();

  const writer = source.writable.getWriter();
  const reader = source.readable.pipeThrough(ctx.tap).getReader();

  void writer.write(new TextEncoder().encode('data: {"type":"error"}\r\r'));

  await reader.read();

  expect(ctx.collected).toStrictEqual([{ type: 'error' }]);
});

test('it joins the data lines of one event', async () => {
  const ctx = setupTest();

  await ctx.readThroughTap(['data: {"type":\ndata: "error"}\n\n']);

  expect(ctx.collected).toStrictEqual([{ type: 'error' }]);
});

test('it collects null for data that is not JSON, and nothing for an event that never ends', async () => {
  const ctx = setupTest();

  await ctx.readThroughTap(['data: [DONE]\n\ndata: {"type":"error"}']);

  expect(ctx.collected).toStrictEqual([null]);
});
