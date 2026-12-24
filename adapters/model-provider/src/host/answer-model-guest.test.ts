import { expect, test } from 'bun:test';
import { answerModelGuest } from './answer-model-guest.ts';
import type { OpenRequest } from './answer-model-guest.ts';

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

test.each([
  ['POST', '/v1/messages/batches'],
  ['GET', '/v1/messages'],
  ['POST', '/v1/files'],
])('it sends no %s to %s, which answers no model request', async (method, path) => {
  const sent: string[] = [];

  const open: OpenRequest = {
    key: 'conversation',
    profile: {
      api: 'anthropic-messages',
      baseURL: 'https://models.example.test',
      model: 'garden-1',
      credential: { kind: 'api_key' },
    },
    send: (url) => {
      sent.push(url);

      return Promise.resolve(new Response('{}'));
    },
    over: new AbortController().signal,
    isSent: false,
    mayCost: false,
  };

  const request = new Request(`http://127.0.0.1/r-1${path}`, { method });

  const answer = await answerModelGuest(new Map([['r-1', open]]), 'conversation', request);

  expect({ status: answer.status, sent }).toStrictEqual({ status: 403, sent: [] });
});
