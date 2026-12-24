import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { buildCodeProvider } from './build-code-provider.ts';

test('it does what its login site answers', async () => {
  const asked: string[] = [];
  const connect = buildCodeProvider('orchard').connect;

  invariant(connect.kind === 'code');

  const checked = await connect.check(
    'handle-fern',
    {
      fetch: (url) => {
        asked.push(url);

        return Promise.resolve(Response.json({ kind: 'refused', reason: 'Not today.' }));
      },
      connect: () => Promise.reject(new Error('the sign-in opens no socket')),
    },
    new AbortController().signal,
  );

  expect({ checked, asked }).toStrictEqual({
    checked: { kind: 'refused', reason: 'Not today.' },
    asked: ['https://login.test/check/handle-fern'],
  });
});
