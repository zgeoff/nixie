import { expect, test } from 'bun:test';
import { answerSignInReturn } from './answer-sign-in-return.ts';

test('it moves the state, the code and the issuer to the fragment of the page that finishes, with no store and no referrer', () => {
  const response = answerSignInReturn(
    new Request(
      'https://nixie.example/sign-in/return?state=s1&code=4%2F0Ab&iss=https%3A%2F%2Faccounts.example',
    ),
  );

  expect({
    status: response.status,
    headers: Object.fromEntries(response.headers),
  }).toStrictEqual({
    status: 303,
    headers: {
      'cache-control': 'no-store',
      'referrer-policy': 'no-referrer',
      location: '/sign-in/finish#state=s1&code=4%2F0Ab&iss=https%3A%2F%2Faccounts.example',
    },
  });
});

test('it carries the error of a service that signed nobody in, and nothing else that came', () => {
  const response = answerSignInReturn(
    new Request('https://nixie.example/sign-in/return?state=s1&error=access_denied&theme=dark'),
  );

  expect(response.headers.get('location')).toBe('/sign-in/finish#state=s1&error=access_denied');
});

test('it refuses anything but a GET with 405', () => {
  const response = answerSignInReturn(
    new Request('https://nixie.example/sign-in/return?state=s1', { method: 'POST' }),
  );

  expect([response.status, response.headers.get('location')]).toStrictEqual([405, null]);
});
