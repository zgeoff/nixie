import { expect, onTestFinished, test } from 'bun:test';
import {
  brotliCompressSync,
  deflateRawSync,
  deflateSync,
  gzipSync,
  zstdCompressSync,
} from 'node:zlib';
import { makeStrictFetch } from './make-strict-fetch';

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

test('it reads an empty body that names an encoding as empty', async () => {
  const ctx = setupTest();
  const url = ctx.serve(new Uint8Array(), 'gzip');

  const response = await ctx.strictFetch(url, {});
  const text = await response.text();

  expect(text).toBe('');
});
