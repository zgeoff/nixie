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

test('it gives one form for keys that are written in padded base64', () => {
  const browser = createTestBrowser('https://push.example.test');
  const keys = browser.registration.keys;

  const parsed = parseRegistration({
    endpoint: browser.registration.endpoint,
    keys: {
      p256dh: Buffer.from(keys.p256dh, 'base64url').toString('base64'),
      auth: Buffer.from(keys.auth, 'base64url').toString('base64'),
    },
  });

  expect(parsed).toStrictEqual({
    kind: 'parsed',
    registration: {
      endpoint: browser.registration.endpoint,
      origin: 'https://push.example.test',
      ...keys,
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

  expect(parseRegistration({ endpoint, keys: browser.registration.keys })).toStrictEqual({
    kind: 'invalid',
    path: ['endpoint'],
    message: 'the endpoint is an https address with no user name in it',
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
  ).toStrictEqual({
    kind: 'invalid',
    path: ['keys'],
    message: 'the keys are a P-256 public key and a secret of 16 bytes, in base64url',
  });
});
