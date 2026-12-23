import { expect, test } from 'bun:test';
import { readRequestBody } from './read-request-body.ts';

function setupTest() {
  const work = new AbortController();

  const canceled: unknown[] = [];

  // It sends one piece and never ends.
  const endless = new ReadableStream<Uint8Array>({
    start: (controller) => {
      controller.enqueue(new Uint8Array([1, 2]));
    },
    cancel: (reason) => {
      canceled.push(reason);
    },
  });

  return {
    work,
    canceled,
    endless: new Request('https://shed.test/', { method: 'POST', body: endless }),
  };
}

test('it reads a whole body', async () => {
  const ctx = setupTest();

  const request = new Request('https://shed.test/', { method: 'POST', body: 'a rake, a spade' });

  const body = await readRequestBody(request, ctx.work.signal);

  expect(new TextDecoder().decode(body ?? undefined)).toBe('a rake, a spade');
});

test('it reads no body as null', async () => {
  const ctx = setupTest();

  const body = await readRequestBody(new Request('https://shed.test/'), ctx.work.signal);

  expect(body).toBeNull();
});

test('it ends the stream of a body once the work ends', async () => {
  const ctx = setupTest();

  const ended = new Error('the work has ended');

  const reading = readRequestBody(ctx.endless, ctx.work.signal);

  ctx.work.abort(ended);

  await expect(reading).rejects.toThrow('the work has ended');

  expect(ctx.canceled).toStrictEqual([ended]);
});
