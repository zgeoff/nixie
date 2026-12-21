import { expect, test } from 'bun:test';
import { openFile } from './open-file.ts';

function setupTest(response: () => Response) {
  const requests: { url: string; headers: RequestInit['headers'] }[] = [];

  return {
    requests,
    open: (fileID: string, baseURL = 'https://nixie.test') =>
      openFile(
        {
          baseURL,
          headers: { 'x-nixie-client': 'web' },
          fetch: (url, init) => {
            requests.push({ url, headers: init.headers });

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

test('it asks the file route under the base path, with the query string and the plain headers', async () => {
  const ctx = setupTest(() => new Response('x'));

  await ctx.open('fle 3k9a', 'https://nixie.test/home/?space=7');

  expect(ctx.requests).toStrictEqual([
    {
      url: 'https://nixie.test/home/rpc/files/fle%203k9a?space=7',
      headers: { 'x-nixie-client': 'web' },
    },
  ]);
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
