import { expect, test } from 'bun:test';
import { guardBody } from './guard-body.ts';

function setupTest() {
  const faults: unknown[] = [];

  return {
    faults,
    onFault: (error: unknown): void => {
      faults.push(error);
    },

    // A body that gives one chunk, then fails with the error.
    buildFailingBody: (error: Error) => {
      const sent = { count: 0 };

      return new ReadableStream<Uint8Array>({
        pull: (controller) => {
          sent.count += 1;

          if (sent.count === 1) {
            controller.enqueue(new TextEncoder().encode('peas'));
          } else {
            controller.error(error);
          }
        },
      });
    },
  };
}

test('it gives the whole answer as it was', async () => {
  const ctx = setupTest();

  const answer = new Response('peas and beans', {
    status: 201,
    headers: [
      ['content-type', 'text/plain'],
      ['set-cookie', 'bed=1'],
      ['set-cookie', 'row=2'],
    ],
  });

  const guarded = guardBody(answer, ctx.onFault);

  expect({
    status: guarded.status,
    type: guarded.headers.get('content-type'),
    cookies: guarded.headers.getSetCookie(),
    text: await guarded.text(),
    faults: ctx.faults,
  }).toStrictEqual({
    status: 201,
    type: 'text/plain',
    cookies: ['bed=1', 'row=2'],
    text: 'peas and beans',
    faults: [],
  });
});

test('it gives an answer with no body as it was', () => {
  const ctx = setupTest();

  const answer = new Response(null, { status: 404 });

  expect(guardBody(answer, ctx.onFault)).toBe(answer);
});

test('it reports the error of a body that fails, and cuts the body with no reason', async () => {
  const ctx = setupTest();

  const error = new Error('the bed flooded');

  const guarded = guardBody(new Response(ctx.buildFailingBody(error)), ctx.onFault);
  const body: ReadableStream<Uint8Array> | null = guarded.body;
  const reader = body?.getReader();

  const first = await reader?.read();
  const [second] = await Promise.allSettled([reader?.read()]);

  expect({
    first: new TextDecoder().decode(first?.value),
    second,
    faults: ctx.faults,
  }).toStrictEqual({
    first: 'peas',
    second: { status: 'rejected', reason: undefined },
    faults: [error],
  });
});

test('it cuts a body that was called off, and reports nothing', async () => {
  const ctx = setupTest();

  const error = new DOMException('the session closed', 'AbortError');

  const reader = guardBody(
    new Response(ctx.buildFailingBody(error)),
    ctx.onFault,
  ).body?.getReader();

  await reader?.read();

  const [second] = await Promise.allSettled([reader?.read()]);

  expect({ second, faults: ctx.faults }).toStrictEqual({
    second: { status: 'rejected', reason: undefined },
    faults: [],
  });
});

test('it calls the body off when the client goes away in the middle of a read, and reports nothing', async () => {
  const ctx = setupTest();
  const cancelled: unknown[] = [];

  const body = new ReadableStream<Uint8Array>({
    cancel: (reason) => {
      cancelled.push(reason);
    },
  });

  const reader = guardBody(new Response(body), ctx.onFault).body?.getReader();
  const pending = reader?.read();

  await reader?.cancel('gone');

  expect({ read: await pending, cancelled, faults: ctx.faults }).toStrictEqual({
    read: { done: true, value: undefined },
    cancelled: ['gone'],
    faults: [],
  });
});

test('it reports a body that fails to stop once the client went away', async () => {
  const ctx = setupTest();

  const error = new Error('the tap would not close');

  const body = new ReadableStream<Uint8Array>({
    cancel: () => {
      throw error;
    },
  });

  await guardBody(new Response(body), ctx.onFault).body?.cancel();

  expect(ctx.faults).toStrictEqual([error]);
});

test('it throws on a value that is no Response, and names nothing of it', () => {
  const ctx = setupTest();

  expect(() => guardBody({ bed: 'marrowfat' }, ctx.onFault)).toThrowWithMessage(
    TypeError,
    'the answer is no Response',
  );
});
