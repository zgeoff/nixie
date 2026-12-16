import { expect, test } from 'bun:test';
import { buildRecordingFetch } from './build-recording-fetch';

test('it answers each request with the answer it is given, and records the method and URL of each', async () => {
  const recording = buildRecordingFetch(() => new Response('answered', { status: 202 }));

  const first = await recording.fetch('https://rates.example/v1/latest', { method: 'POST' });
  const second = await recording.fetch(new URL('https://rates.example/v1/other'));

  expect({
    statuses: [first.status, second.status],
    text: await first.text(),
    requests: recording.requests,
  }).toStrictEqual({
    statuses: [202, 202],
    text: 'answered',
    requests: [
      { method: 'POST', url: 'https://rates.example/v1/latest' },
      { method: 'GET', url: 'https://rates.example/v1/other' },
    ],
  });
});

test('it hands the answer a Request with the method and headers its caller built', async () => {
  const seen: { method: string; header: string | null }[] = [];

  const recording = buildRecordingFetch((request) => {
    seen.push({ method: request.method, header: request.headers.get('x-trace') });

    return new Response(null, { status: 204 });
  });

  await recording.fetch(
    new Request('https://rates.example/v1/post', {
      method: 'POST',
      headers: { 'x-trace': 'abc' },
      body: 'payload',
    }),
  );

  expect({ seen, requests: recording.requests }).toStrictEqual({
    seen: [{ method: 'POST', header: 'abc' }],
    requests: [{ method: 'POST', url: 'https://rates.example/v1/post' }],
  });
});
