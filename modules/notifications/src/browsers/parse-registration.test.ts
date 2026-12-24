import { expect, test } from 'bun:test';
import { createTestBrowser } from '../test-utils/create-test-browser.ts';
import { parseRegistration } from './parse-registration.ts';

test('it gives one form for an endpoint that is written in another way', () => {
  const browser = createTestBrowser('https://push.example.test');

  expect(
    parseRegistration({
      endpoint: 'HTTPS://Push.Example.TEST:443/a/../send/7#top',
      keys: browser.registration.keys,
    }),
  ).toStrictEqual({
    kind: 'parsed',
    registration: {
      endpoint: 'https://push.example.test/send/7',
      origin: 'https://push.example.test',
      ...browser.registration.keys,
    },
  });
});

test.each([
  'http://push.example.test/send/7',
  ' javascript:alert(1)',
  'https://someone@push.example.test/send/7',
  'https://someone:else@push.example.test/send/7',
  '/send/7',
])('it refuses the endpoint %s', (endpoint) => {
  const browser = createTestBrowser('https://push.example.test');

  expect(parseRegistration({ endpoint, keys: browser.registration.keys })).toMatchObject({
    kind: 'invalid',
    path: ['endpoint'],
  });
});

test.each([
  { title: 'a key of the wrong length', keys: { p256dh: 'BPx' } },
  {
    title: 'a point that is not on the curve',
    keys: { p256dh: Buffer.alloc(65, 4).toString('base64url') },
  },
  { title: 'a secret of the wrong length', keys: { auth: 'BTBZMg' } },
])('it refuses $title', (row) => {
  const browser = createTestBrowser('https://push.example.test');

  expect(
    parseRegistration({
      endpoint: browser.registration.endpoint,
      keys: { ...browser.registration.keys, ...row.keys },
    }),
  ).toMatchObject({ kind: 'invalid', path: ['keys'] });
});
