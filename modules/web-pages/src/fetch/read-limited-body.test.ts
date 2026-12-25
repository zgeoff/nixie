import { expect, test } from 'bun:test';
import { readLimitedBody } from './read-limited-body.ts';

test.each([
  { name: 'below', limit: 9, text: 'marrow', isTruncated: false },
  { name: 'at', limit: 6, text: 'marrow', isTruncated: false },
  { name: 'past', limit: 4, text: 'marr', isTruncated: true },
])('it reads a body $name the limit', async (row) => {
  const body = await readLimitedBody(new Response('marrow'), row.limit);

  expect({
    text: new TextDecoder().decode(body.bytes),
    isTruncated: body.isTruncated,
  }).toStrictEqual({ text: row.text, isTruncated: row.isTruncated });
});

test('it gives up a body with no end once it passes the limit', async () => {
  const stream = { isCancelled: false };

  const endless = new ReadableStream<Uint8Array>({
    pull: (controller) => {
      controller.enqueue(new Uint8Array(3));
    },
    cancel: () => {
      stream.isCancelled = true;
    },
  });

  const body = await readLimitedBody(new Response(endless), 7);

  expect({ bytes: body.bytes.byteLength, ...stream }).toStrictEqual({
    bytes: 7,
    isCancelled: true,
  });
});

test('it reads a reply with no body as empty', async () => {
  const body = await readLimitedBody(new Response(null, { status: 204 }), 7);

  expect(body).toStrictEqual({ bytes: new Uint8Array(0), isTruncated: false });
});
