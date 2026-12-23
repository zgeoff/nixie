import { expect, test } from 'bun:test';
import { toSettledResult } from '@zgeoff/std';
import { buildClosingBody } from './build-closing-body.ts';

test('it gives every byte in order, and says once that it is done', async () => {
  const done: string[] = [];
  const bytes = Uint8Array.from({ length: 150_000 }, (_, index) => index % 251);

  const body = buildClosingBody(
    bytes,
    () => false,
    () => {
      done.push('done');
    },
  );

  const read = await new Response(body).bytes();

  expect({ isSame: Bun.deepEquals(read, bytes), done }).toStrictEqual({
    isSame: true,
    done: ['done'],
  });
});

test('it gives an empty file as an empty body', async () => {
  const body = buildClosingBody(
    new Uint8Array(0),
    () => false,
    () => {},
  );

  const read = await new Response(body).bytes();

  expect(read.byteLength).toBe(0);
});

test('it gives none of the bytes that are left once it closes', async () => {
  const done: string[] = [];

  const closing = new AbortController();

  const reader = buildClosingBody(
    new Uint8Array(150_000),
    () => closing.signal.aborted,
    () => {
      done.push('done');
    },
  ).getReader();

  const first = await reader.read();

  closing.abort();

  const second = await toSettledResult(reader.read());

  expect({ firstBytes: first.value?.byteLength, second, done }).toStrictEqual({
    firstBytes: 65_536,
    second: {
      status: 'rejected',
      reason: expect.objectContaining({ name: 'AbortError' }),
    },
    done: ['done'],
  });
});

test('it says it is done when the client goes away', async () => {
  const done: string[] = [];

  const body = buildClosingBody(
    new Uint8Array(150_000),
    () => false,
    () => {
      done.push('done');
    },
  );

  await body.cancel();

  expect(done).toStrictEqual(['done']);
});
