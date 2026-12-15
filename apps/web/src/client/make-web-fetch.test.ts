import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { webOrigin } from '../test-utils/mocks/web-origin';
import { sendTestRequest } from '../test-utils/send-test-request';
import { makeWebFetch } from './make-web-fetch';

test.each(['/voice/audio.js', '/voice/create-interrupt-detector.js'])(
  'it serves %s to the browser as a worklet module',
  async (path) => {
    const webFetch = makeWebFetch({
      apiURL: 'https://api.example.test',
      fetch: sendTestRequest,
      clientDir: join(import.meta.dir, '../../public'),
      startFetch: () => new Response('missing', { status: 404 }),
    });

    const response = await webFetch(new Request(`https://app.example.test${path}`));

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('javascript');
    expect(response.headers.get('cache-control')).toBe('no-cache');
  },
);

test('it probes the API through the fetch it is given', async () => {
  const sent: string[] = [];

  const webFetch = makeWebFetch({
    apiURL: webOrigin,
    fetch: (url, init) => {
      sent.push(url);

      return sendTestRequest(url, init);
    },
    clientDir: join(import.meta.dir, '../../public'),
    startFetch: () => new Response('missing', { status: 404 }),
  });

  const response = await webFetch(new Request('https://web.example.test/health/ready'));

  expect(response.status).toBe(200);
  expect(sent).toHaveLength(1);
  expect(sent[0]).toStartWith(`${webOrigin}/rpc/`);
});

test('it answers the return route of a Google consent through the fetch it is given', async () => {
  const sent: string[] = [];

  const webFetch = makeWebFetch({
    apiURL: webOrigin,
    fetch: (url, init) => {
      sent.push(new URL(url).pathname);

      return sendTestRequest(url, init);
    },
    clientDir: join(import.meta.dir, '../../public'),
    startFetch: () => new Response('missing', { status: 404 }),
  });

  await webFetch(
    new Request('https://web.example.test/connections/google/return?state=abc&code=4'),
  );

  expect(sent).toStrictEqual(['/rpc/nixie/read']);
});
