import { expect, test } from 'bun:test';
import { toSettledResult } from '@zgeoff/std';
import { readErrorStatus } from '../errors/read-error-status.ts';
import { uploadFile } from './upload-file.ts';

interface SentUpload {
  readonly url: string;
  readonly method: string | undefined;
  readonly headers: Readonly<Record<string, string>>;
  readonly text: string;
}

function setupTest(answer: () => Response) {
  const sent: SentUpload[] = [];

  return {
    sent,
    upload: (file: File) =>
      uploadFile(
        {
          baseURL: 'https://nixie.test/home/?space=7',
          headers: { 'x-nixie-client': 'web' },
          fetch: async (url, init) => {
            const text = await new Response(init.body).text();

            sent.push({
              url,
              method: init.method,
              headers: Object.fromEntries(new Headers(init.headers)),
              text,
            });

            return answer();
          },
        },
        file,
      ),
  };
}

test('it sends the bytes with their name and type under the base path, and answers the file ID', async () => {
  const ctx = setupTest(() => Response.json({ file: 'fle_3k9a' }));

  const uploaded = await ctx.upload(
    new File(['parsnip,4'], 'harvest plan.csv', { type: 'text/csv' }),
  );

  expect({ uploaded, sent: ctx.sent }).toStrictEqual({
    uploaded: { kind: 'uploaded', fileID: 'fle_3k9a' },
    sent: [
      {
        url: 'https://nixie.test/home/rpc/files/?space=7&name=harvest+plan.csv',
        method: 'POST',
        headers: { 'content-type': 'text/csv', 'x-nixie-client': 'web' },
        text: 'parsnip,4',
      },
    ],
  });
});

test.each([{ status: 403 }, { status: 422 }])(
  'it answers why nixie took no file when the route answers $status',
  async (row) => {
    const ctx = setupTest(() => Response.json({ kind: 'too-long' }, { status: row.status }));

    const uploaded = await ctx.upload(new File(['la'], 'song.mp3', { type: 'audio/mpeg' }));

    expect(uploaded).toStrictEqual({ kind: 'refused', result: { kind: 'too-long' } });
  },
);

test.each([413, 431])('it preserves HTTP %i when the upload request fails', async (status) => {
  const ctx = setupTest(() => new Response(null, { status }));

  const result = await toSettledResult(ctx.upload(new File(['seed'], 'notes.txt')));

  expect(result.status === 'rejected' && readErrorStatus(result.reason)).toBe(status);
});

test.each([
  [401, 'UNAUTHORIZED'],
  [403, 'FORBIDDEN'],
])('it throws the oRPC error that HTTP %i names', async (status, code) => {
  const ctx = setupTest(() => new Response(null, { status }));

  await expect(ctx.upload(new File(['la'], 'song.mp3'))).rejects.toMatchObject({
    code,
    data: { status },
  });
});

test('it refuses an empty file, and sends nothing for it', async () => {
  const asked: string[] = [];

  const ctx = setupTest(() => {
    asked.push('upload');

    return Response.json({ file: 'file-1' });
  });

  const uploaded = await ctx.upload(new File([], 'leaf.png', { type: 'image/png' }));

  expect({ uploaded, asked }).toStrictEqual({
    uploaded: { kind: 'refused', result: { kind: 'empty' } },
    asked: [],
  });
});

test('it hands the signal that stops the upload to the request', async () => {
  const link = new AbortController();

  const signals: unknown[] = [];

  await uploadFile(
    {
      baseURL: 'https://nixie.test/',
      fetch: (_url, init) => {
        signals.push(init.signal);

        return Promise.resolve(Response.json({ file: 'file-1' }));
      },
    },
    new File(['la'], 'song.mp3'),
    { signal: link.signal },
  );

  expect(signals).toStrictEqual([link.signal]);
});
