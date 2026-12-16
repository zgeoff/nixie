import { expect, test } from 'bun:test';
import { buildRecordingFetch } from '../test-utils/build-recording-fetch';
import { makePushFetch } from './make-push-fetch';

test('it posts each push through the fetch it is given, with the proxy that checks the address', async () => {
  const proxies: unknown[] = [];
  const recording = buildRecordingFetch(() => new Response(null, { status: 201 }));

  const send: typeof fetch = Object.assign(
    (input: string | URL | Request, init?: BunFetchRequestInit) => {
      proxies.push(init?.proxy);

      return recording.fetch(input, init);
    },
    { preconnect: fetch.preconnect },
  );

  const pushFetch = makePushFetch('http://127.0.0.1:4100', send);

  const response = await pushFetch('https://push.example/send/browser-one', { method: 'POST' });

  expect({ status: response.status, requests: recording.requests, proxies }).toStrictEqual({
    status: 201,
    requests: [{ method: 'POST', url: 'https://push.example/send/browser-one' }],
    proxies: [{ url: 'http://127.0.0.1:4100', respectNoProxy: false }],
  });
});
