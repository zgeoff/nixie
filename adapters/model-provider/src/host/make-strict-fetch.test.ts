import { expect, onTestFinished, test } from 'bun:test';
import {
  brotliCompressSync,
  deflateRawSync,
  deflateSync,
  gzipSync,
  zstdCompressSync,
} from 'node:zlib';
import { makeStrictFetch } from './make-strict-fetch.ts';

// A loopback server, because Bun decodes a body in its transport, which a mocked answer skips.
function setupTest() {
  return {
    strictFetch: makeStrictFetch(fetch),
    serve: (body: Uint8Array, encoding: string) => {
      const server = Bun.serve({
        hostname: '127.0.0.1',
        port: 0,
        fetch: () =>
          new Response(new Uint8Array(body), {
            status: 201,
            headers: { 'content-encoding': encoding },
          }),
      });

      onTestFinished(() => server.stop(true));

      return server.url.href;
    },
  };
}

test.each([
  { form: 'gzip', encoding: 'gzip', compress: (text: string): Buffer => gzipSync(text) },
  { form: 'x-gzip', encoding: 'x-gzip', compress: (text: string): Buffer => gzipSync(text) },
  { form: 'deflate', encoding: 'deflate', compress: (text: string): Buffer => deflateSync(text) },
  {
    form: 'raw deflate',
    encoding: 'deflate',
    compress: (text: string): Buffer => deflateRawSync(text),
  },
  { form: 'Brotli', encoding: 'br', compress: (text: string): Buffer => brotliCompressSync(text) },
  { form: 'zstd', encoding: 'zstd', compress: (text: string): Buffer => zstdCompressSync(text) },
  { form: 'plain', encoding: 'identity', compress: (text: string): Buffer => Buffer.from(text) },
])('it reads a whole $form body', async (row) => {
  const ctx = setupTest();
  const url = ctx.serve(row.compress('data: kettle\n\ndata: lamp\n\n'), row.encoding);

  const response = await ctx.strictFetch(url, {});
  const text = await response.text();

  expect([response.status, text]).toStrictEqual([201, 'data: kettle\n\ndata: lamp\n\n']);
});

test.each([
  { form: 'gzip', encoding: 'gzip', compress: (text: string): Buffer => gzipSync(text) },
  { form: 'deflate', encoding: 'deflate', compress: (text: string): Buffer => deflateSync(text) },
  {
    form: 'raw deflate',
    encoding: 'deflate',
    compress: (text: string): Buffer => deflateRawSync(text),
  },
  { form: 'Brotli', encoding: 'br', compress: (text: string): Buffer => brotliCompressSync(text) },
  { form: 'zstd', encoding: 'zstd', compress: (text: string): Buffer => zstdCompressSync(text) },
])('it rejects the read of a $form body that is cut short', async (row) => {
  const ctx = setupTest();
  const whole = row.compress('data: kettle\n\ndata: lamp\n\n');
  const url = ctx.serve(whole.subarray(0, -5), row.encoding);

  const response = await ctx.strictFetch(url, {});

  await expect(response.text()).rejects.toThrow();
});

test('it reads a raw deflate body whose first byte looks like a zlib header', async () => {
  const ctx = setupTest();

  const stored = new Uint8Array([8, 1, 0, 254, 255, 65, 1, 1, 0, 254, 255, 66]);

  const url = ctx.serve(stored, 'deflate');

  const response = await ctx.strictFetch(url, {});
  const text = await response.text();

  expect(text).toBe('AB');
});

test('it answers with the status before the first byte of a compressed body arrives', async () => {
  const held = Promise.withResolvers<Uint8Array<ArrayBuffer>>();

  const strictFetch = makeStrictFetch(() =>
    Promise.resolve(
      new Response(
        new ReadableStream({
          pull: async (controller) => {
            const chunk = await held.promise;

            controller.enqueue(chunk);
            controller.close();
          },
        }),
        { status: 401, headers: { 'content-encoding': 'gzip' } },
      ),
    ),
  );

  const response = await strictFetch('http://127.0.0.1/', {});

  held.resolve(new Uint8Array(gzipSync('expired')));

  const text = await response.text();

  expect([response.status, text]).toStrictEqual([401, 'expired']);
});

test.each([
  { moment: 'before its first byte', sent: [] },
  {
    moment: 'after its first bytes',
    sent: [new Uint8Array(gzipSync('data: kettle').subarray(0, 12))],
  },
])('it cancels the reply of the model API when the reader stops $moment', async (row) => {
  const cancelled = Promise.withResolvers<unknown>();

  const strictFetch = makeStrictFetch(() =>
    Promise.resolve(
      new Response(
        new ReadableStream({
          start: (controller) => {
            row.sent.forEach((chunk) => {
              controller.enqueue(chunk);
            });
          },
          cancel: cancelled.resolve,
        }),
        { headers: { 'content-encoding': 'gzip' } },
      ),
    ),
  );

  const response = await strictFetch('http://127.0.0.1/', {});

  await response.body?.cancel('the reader left');

  const reason = await cancelled.promise;

  expect(reason).toBe('the reader left');
});

test('it reads an empty body that names an encoding as empty', async () => {
  const ctx = setupTest();
  const url = ctx.serve(new Uint8Array(), 'gzip');

  const response = await ctx.strictFetch(url, {});
  const text = await response.text();

  expect(text).toBe('');
});
