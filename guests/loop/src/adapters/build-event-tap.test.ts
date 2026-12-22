import { expect, test } from 'bun:test';
import { ignoreRejection } from '@zgeoff/std';
import type { EventTapLimits } from './build-event-tap';
import { buildEventTap } from './build-event-tap';

function setupTest() {
  const collected: unknown[] = [];
  const limitsHit: string[] = [];

  const encoder = new TextEncoder();

  const collect = (data: unknown) => {
    collected.push(data);
  };

  const onLimit = () => {
    limitsHit.push('limit');
  };

  return {
    collected,
    limitsHit,
    tap: buildEventTap(collect, { eventLength: 1 << 20, responseBytes: 1 << 20 }, onLimit),
    buildLimitedTap: (limits: EventTapLimits) => buildEventTap(collect, limits, onLimit),
    readThroughTap: (chunks: readonly string[], tap: TransformStream<Uint8Array, Uint8Array>) => {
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

  const text = await ctx.readThroughTap(
    [
      'event: message_start\ndata: {"type":"mess',
      'age_start"}\n\nevent: error\r\ndata: {"type":"error","code":"rate_limit_exceeded"}\r\n\r\n',
    ],
    ctx.tap,
  );

  expect({ text, collected: ctx.collected }).toStrictEqual({
    text: 'event: message_start\ndata: {"type":"message_start"}\n\nevent: error\r\ndata: {"type":"error","code":"rate_limit_exceeded"}\r\n\r\n',
    collected: [{ type: 'message_start' }, { type: 'error', code: 'rate_limit_exceeded' }],
  });
});

test('it collects each event of a stream whose lines end in CR only', async () => {
  const ctx = setupTest();

  await ctx.readThroughTap(
    [
      'event: response.created\rdata: {"type":"response.created"}\r\revent: error\rdata: {"type":"error"}\r\r',
    ],
    ctx.tap,
  );

  expect(ctx.collected).toStrictEqual([{ type: 'response.created' }, { type: 'error' }]);
});

test('it reads a CRLF split across 2 chunks between 2 data lines as one line end', async () => {
  const ctx = setupTest();

  await ctx.readThroughTap(['data: {"type":\r', '\ndata: "error"}\r\n\r\n'], ctx.tap);

  expect(ctx.collected).toStrictEqual([{ type: 'error' }]);
});

test('it collects an event as the CR at the end of its chunk ends it', async () => {
  const ctx = setupTest();

  const source = new TransformStream<Uint8Array, Uint8Array>();

  const writer = source.writable.getWriter();
  const reader = source.readable.pipeThrough(ctx.tap).getReader();

  ignoreRejection(
    writer.write(new TextEncoder().encode('data: {"type":"error"}\r\r')),
    'the read below gets the failure of the stream',
  );

  await reader.read();

  expect(ctx.collected).toStrictEqual([{ type: 'error' }]);
});

test('it joins the data lines of one event', async () => {
  const ctx = setupTest();

  await ctx.readThroughTap(['data: {"type":\ndata: "error"}\n\n'], ctx.tap);

  expect(ctx.collected).toStrictEqual([{ type: 'error' }]);
});

test('it collects null for data that is not JSON', async () => {
  const ctx = setupTest();

  await ctx.readThroughTap(['data: [DONE]\n\n'], ctx.tap);

  expect(ctx.collected).toStrictEqual([null]);
});

test.each([
  { name: 'no blank line', text: 'event: error\ndata: {"type":"error"}\n' },
  { name: 'no line end', text: 'event: error\ndata: {"type":"error"}' },
])('it collects the last event when the stream ends with $name', async (row) => {
  const ctx = setupTest();

  await ctx.readThroughTap([row.text], ctx.tap);

  expect(ctx.collected).toStrictEqual([{ type: 'error' }]);
});

test.each<{
  readonly name: string;
  readonly limits: EventTapLimits;
  readonly chunks: readonly string[];
  readonly collected: unknown[];
}>([
  {
    name: 'an event past its length',
    limits: { eventLength: 16, responseBytes: 1024 },
    chunks: ['data: {"type":"', 'error","pad":"0123456789"}\n\n'],
    collected: [],
  },
  {
    name: 'a line that never ends past the event length',
    limits: { eventLength: 16, responseBytes: 1024 },
    chunks: ['data: {"type":"error","pad":"0123456789'],
    collected: [],
  },
  {
    name: 'a response past its bytes',
    limits: { eventLength: 1024, responseBytes: 32 },
    chunks: ['data: {"type":"a"}\n\n', 'data: {"type":"b"}\n\n'],
    collected: [{ type: 'a' }],
  },
  {
    name: 'an event of short data lines past its length',
    limits: { eventLength: 64, responseBytes: 1024 },
    chunks: [`${'data: 1\n'.repeat(12)}\n`],
    collected: [],
  },
  {
    name: 'an event whose comment and event lines pass its length',
    limits: { eventLength: 64, responseBytes: 1024 },
    chunks: [`: ${'k'.repeat(40)}\nevent: ${'k'.repeat(40)}\ndata: 1\n\n`],
    collected: [],
  },
])(
  'it errors the stream, reports the limit and collects no event past it for $name',
  async (row) => {
    const ctx = setupTest();
    const reading = ctx.readThroughTap(row.chunks, ctx.buildLimitedTap(row.limits));

    expect({
      result: await Promise.allSettled([reading]),
      limitsHit: ctx.limitsHit,
      collected: ctx.collected,
    }).toStrictEqual({
      result: [{ status: 'rejected', reason: expect.any(Error) }],
      limitsHit: ['limit'],
      collected: row.collected,
    });
  },
);

test('it reads a line split across 50 000 chunks as one line, scanning each chunk once', async () => {
  const ctx = setupTest();
  const tap = ctx.buildLimitedTap({ eventLength: 1 << 24, responseBytes: 1 << 24 });
  const chunks = ['data: "', ...Array.from({ length: 50_000 }, () => 'k'.repeat(40)), '"\n\n'];

  await ctx.readThroughTap(chunks, tap);

  expect(ctx.collected).toStrictEqual(['k'.repeat(2_000_000)]);
});
