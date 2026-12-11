import { expect, test } from 'bun:test';
import { buildEventTap } from './build-event-tap';

function setupTest() {
  const collected: unknown[] = [];

  const encoder = new TextEncoder();

  return {
    collected,
    readThroughTap: (chunks: readonly string[]) => {
      const source = new ReadableStream<Uint8Array>({
        start: (controller) => {
          for (const chunk of chunks) {
            controller.enqueue(encoder.encode(chunk));
          }

          controller.close();
        },
      });

      return new Response(source.pipeThrough(buildEventTap((data) => collected.push(data)))).text();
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
