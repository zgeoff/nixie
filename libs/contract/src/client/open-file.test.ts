import { expect, test } from 'bun:test';
import { toSettledResult } from '@zgeoff/std';
import { readErrorStatus } from '../errors/read-error-status.ts';
import type { NixieLinkOptions } from '../link/build-rpc-link.ts';
import { openFile } from './open-file.ts';

function setupTest(response: () => Response) {
  const requests: { url: string; headers: Record<string, string> }[] = [];

  return {
    requests,
    open: (fileID: string, baseURL = 'https://nixie.test') =>
      openFile(
        {
          baseURL,
          headers: { 'x-nixie-client': 'web' },
          fetch: (url, init) => {
            requests.push({ url, headers: Object.fromEntries(new Headers(init.headers)) });

            return Promise.resolve(response());
          },
        },
        fileID,
      ),
  };
}

test('it opens a file under the name and type the route serves it with', async () => {
  const ctx = setupTest(
    () =>
      new Response('parsnip,4', {
        headers: {
          'content-type': 'application/octet-stream',
          'content-disposition': "attachment; filename*=UTF-8''beds%2Fharvest%20plan.csv",
        },
      }),
  );

  const opened = await ctx.open('fle_3k9a');

  const file = opened.kind === 'opened' ? opened.file : null;

  expect(file).toMatchObject({
    name: 'beds/harvest plan.csv',
    type: 'application/octet-stream',
    size: 9,
  });
});

test('it asks the file route under the base path, with the query string and the headers of the link', async () => {
  const ctx = setupTest(() => new Response('x'));

  await ctx.open('fle 3k9a', 'https://nixie.test/home/?space=7');

  expect(ctx.requests).toStrictEqual([
    {
      url: 'https://nixie.test/home/rpc/files/fle%203k9a?space=7',
      headers: { 'x-nixie-client': 'web' },
    },
  ]);
});

test("it asks for one of a feature's own downloads by its name and its ID", async () => {
  const urls: string[] = [];

  await openFile(
    {
      baseURL: 'https://nixie.test/home/',
      fetch: (url) => {
        urls.push(url);

        return Promise.resolve(new Response('x'));
      },
    },
    'plan 1',
    { download: 'bed-plans' },
  );

  expect(urls).toStrictEqual(['https://nixie.test/home/rpc/files/bed-plans/plan%201']);
});

test('it asks for the thumbnail of a picture', async () => {
  const urls: string[] = [];

  await openFile(
    {
      baseURL: 'https://nixie.test',
      fetch: (url) => {
        urls.push(url);

        return Promise.resolve(new Response('x'));
      },
    },
    'fle_3k9a',
    { size: 'thumbnail' },
  );

  expect(urls).toStrictEqual(['https://nixie.test/rpc/files/fle_3k9a?size=thumbnail']);
});

test("it returns files.open's result when the route refuses the file", async () => {
  const refusal = { kind: 'refused', actionID: 'action-1', refusal: { kind: 'no-file' } };
  const ctx = setupTest(() => Response.json(refusal, { status: 403 }));

  const opened = await ctx.open('fle_3k9a');

  expect(opened).toStrictEqual({ kind: 'refused', result: refusal });
});

test('it returns missing when the route holds no bytes for the file', async () => {
  const ctx = setupTest(() => new Response('not found', { status: 404 }));

  const opened = await ctx.open('fle_3k9a');

  expect(opened).toStrictEqual({ kind: 'missing' });
});

test.each([423, 507])('it preserves HTTP %i when the open request fails', async (status) => {
  const ctx = setupTest(() => new Response(null, { status }));

  const result = await toSettledResult(ctx.open('fle_3k9a'));

  expect(result.status === 'rejected' && readErrorStatus(result.reason)).toBe(status);
});

test.each([
  [401, 'UNAUTHORIZED'],
  [403, 'FORBIDDEN'],
  [423, 'SESSION_LOCKED'],
  [503, 'SERVICE_UNAVAILABLE'],
])('it throws the oRPC error that HTTP %i names', async (status, code) => {
  const ctx = setupTest(() => new Response(null, { status }));
  const opening = ctx.open('fle_3k9a');

  await expect(opening).rejects.toMatchObject({ code, data: { status } });
});

test('it sends the headers a callback works out, and those of a Headers object', async () => {
  const requests: Headers[] = [];

  const openWith = (headers: NixieLinkOptions['headers']) =>
    openFile(
      {
        baseURL: 'https://nixie.test',
        headers,
        fetch: (_url, init) => {
          requests.push(new Headers(init.headers));

          return Promise.resolve(new Response('x'));
        },
      },
      'fle_3k9a',
    );

  await openWith(() => Promise.resolve({ authorization: 'Bearer pea-pod' }));
  await openWith(new Headers({ authorization: 'Bearer bean-pod' }));

  expect(requests.map((headers) => headers.get('authorization'))).toStrictEqual([
    'Bearer pea-pod',
    'Bearer bean-pod',
  ]);
});
