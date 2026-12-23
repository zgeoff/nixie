import { expect, test } from 'bun:test';
import { scrubReply } from './scrub-reply.ts';

test('it cuts the secret out of the headers and the body, split across chunks', async () => {
  const body = new ReadableStream<Uint8Array>({
    start: (controller) => {
      controller.enqueue(Buffer.from('data: key-par'));
      controller.enqueue(Buffer.from('snip-1\n\n'));
      controller.close();
    },
  });

  const reply = scrubReply(
    new Response(body, { status: 401, headers: { 'x-echo': 'key-parsnip-1' } }),
    'key-parsnip-1',
    'POST',
  );

  expect({
    status: reply.status,
    echo: reply.headers.get('x-echo'),
    text: await reply.text(),
  }).toStrictEqual({
    status: 401,
    echo: '[secret removed]',
    text: 'data: [secret removed]\n\n',
  });
});
