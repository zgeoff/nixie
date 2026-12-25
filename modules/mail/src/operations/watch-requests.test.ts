import { expect, test } from 'bun:test';
import { PlaceRefusedError } from '@heynixie/kernel';
import { toSettledResult } from '@zgeoff/std';
import { watchRequests } from './watch-requests.ts';

test('it tells of no request before the first one', () => {
  const watched = watchRequests({ fetch: () => Promise.resolve(new Response('ok')) });

  expect(watched.hasLeft()).toBeFalse();
});

test('it passes a request on, and tells that it left', async () => {
  const asked: unknown[] = [];

  const watched = watchRequests({
    fetch: (...request) => {
      asked.push(request);

      return Promise.resolve(new Response('ok'));
    },
  });

  const reply = await watched.network.fetch('https://api.mail.example/mail', { method: 'GET' });
  const text = await reply.text();

  expect({ asked, text, hasLeft: watched.hasLeft() }).toStrictEqual({
    asked: [['https://api.mail.example/mail', { method: 'GET' }]],
    text: 'ok',
    hasLeft: true,
  });
});

test.each([
  ['nothing left when the network refused the place', new PlaceRefusedError('a', 'no'), false],
  ['a request may have left when it failed on the way', new Error('the line broke'), true],
])('it tells that %s, and throws the same error', async (_name, failure, hasLeft) => {
  const watched = watchRequests({ fetch: () => Promise.reject(failure) });

  const sent = await toSettledResult(watched.network.fetch('https://api.mail.example/mail'));

  expect({ sent, hasLeft: watched.hasLeft() }).toStrictEqual({
    sent: { status: 'rejected', reason: failure },
    hasLeft,
  });
});
