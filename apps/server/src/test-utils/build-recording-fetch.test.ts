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
