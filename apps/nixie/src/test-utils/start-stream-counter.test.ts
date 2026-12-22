import { expect, onTestFinished, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import { startStreamCounter } from './start-stream-counter.ts';

test('it passes each request on, and counts a live stream until its browser ends it', async () => {
  const target = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: (request) =>
      new URL(request.url).pathname === '/rpc/live/follow'
        ? new Response(
            new ReadableStream({
              start: (stream) => {
                stream.enqueue('opened');
              },
            }),
          )
        : new Response('a page'),
  });

  const counter = startStreamCounter(target.url.origin);

  onTestFinished(async () => {
    await counter.stop();
    await target.stop(true);
  });

  const leave = new AbortController();

  const stream = await fetch(`${counter.url}/rpc/live/follow`, { signal: leave.signal });
  const page = await fetch(counter.url);
  const text = await page.text();

  const whileOpen = counter.countOpen();

  leave.abort();

  await waitFor(() => {
    expect(counter.countOpen()).toBe(0);
  });

  expect({ status: stream.status, text, whileOpen }).toStrictEqual({
    status: 200,
    text: 'a page',
    whileOpen: 1,
  });
});
