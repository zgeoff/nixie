import { expect, test } from 'bun:test';
import { buildRecordedSend } from './build-recorded-send.ts';

test('it records each request and answers with the next response', async () => {
  const recorded = buildRecordedSend([new Response('first', { status: 201 })]);

  const reply = await recorded.send('https://garden.test/beds', {
    method: 'POST',
    headers: { 'x-bed': 'tomato' },
    body: 'water',
    redirect: 'manual',
  });

  expect({
    status: reply.status,
    text: await reply.text(),
    requests: recorded.requests,
  }).toStrictEqual({
    status: 201,
    text: 'first',
    requests: [
      {
        url: 'https://garden.test/beds',
        method: 'POST',
        headers: { 'x-bed': 'tomato' },
        redirect: 'manual',
        body: 'water',
      },
    ],
  });
});

test('it answers 500 once the responses run out', async () => {
  const recorded = buildRecordedSend([]);

  const reply = await recorded.send('https://garden.test/beds', {});

  expect(reply.status).toBe(500);
});
