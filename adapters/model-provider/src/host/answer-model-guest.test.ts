import { expect, test } from 'bun:test';
import { answerModelGuest } from './answer-model-guest.ts';

test('it refuses a request whose host is no host with an empty 400', async () => {
  // Bun's server gives such an address, and a request built in code can't hold one.
  const request = new Request('http://127.0.0.1/kettle');

  Object.defineProperty(request, 'url', { value: 'http://[marrowfat/kettle' });

  const answer = await answerModelGuest(new Map(), 'conversation', request);

  expect({ status: answer.status, body: await answer.text() }).toStrictEqual({
    status: 400,
    body: '',
  });
});
