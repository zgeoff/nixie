import { expect, test } from 'bun:test';
import { UnreadableEventError } from '@heynixie/kernel';
import { parseSitesPayload } from './parse-sites-payload.ts';

test.each([
  {},
  {
    sites: {
      origins: ['https://shed.test'],
      hostSuffixes: ['.api.shed.test'],
      paths: ['/tools/'],
      methods: ['GET'],
      placement: { kind: 'header', header: 'authorization', scheme: 'bearer' },
    },
  },
  {
    sites: {
      origins: ['https://shed.test'],
      methods: ['GET'],
      placement: {
        kind: 'typed',
        parts: { serial: { hide: 'as-text' }, pin: { hide: 'as-lone-digits' } },
        whileTyped: 'hold-tab',
      },
    },
    signIn: {
      tokenURL: 'https://shed.test/token',
      revokeURL: 'https://shed.test/revoke',
      origins: ['https://shed.test'],
      clientID: 'nixie-shed',
      clientSecret: 'client-secret-shed',
      format: 'json',
    },
  },
  {
    signIn: {
      tokenURL: 'https://shed.test/token',
      origins: ['https://shed.test'],
      clientID: 'nixie-shed',
    },
  },
])('it reads %o', (payload) => {
  expect(parseSitesPayload('secrets.sites-changed', payload)).toStrictEqual(payload);
});

test('it drops a field beside the sites that it does not know', () => {
  expect(parseSitesPayload('secrets.sites-changed', { stale: true })).toStrictEqual({});
});

test.each([
  [
    'a site that is no web address',
    { origins: ['ftp://shed.test'], methods: ['GET'], placement: { kind: 'query', name: 'key' } },
    'sites.origins.0',
  ],
  [
    'a method it does not know',
    { origins: ['https://shed.test'], methods: ['DIG'], placement: { kind: 'query', name: 'key' } },
    'sites.methods.0',
  ],
  [
    'an unknown field that may have narrowed the sites',
    {
      origins: ['https://shed.test'],
      methods: ['GET'],
      placement: { kind: 'query', name: 'key' },
      untilMs: 9,
    },
    'sites',
  ],
  [
    'an unknown field that may have narrowed the placement',
    {
      origins: ['https://shed.test'],
      methods: ['GET'],
      placement: { kind: 'query', name: 'key', onlyFor: 'tools' },
    },
    'sites.placement',
  ],
])('it refuses sites with %s, and names the field', (_name, sites, field) => {
  expect(() => parseSitesPayload('secrets.sites-changed', { sites })).toThrowWithMessage(
    UnreadableEventError,
    `secrets.sites-changed has no usable ${field}`,
  );
});

test.each([
  [
    'an address over plain http',
    {
      tokenURL: 'http://shed.test/token',
      origins: ['https://shed.test'],
      clientID: 'nixie-shed',
    },
    'signIn.tokenURL',
  ],
  [
    'an unknown field that may have narrowed it',
    {
      tokenURL: 'https://shed.test/token',
      origins: ['https://shed.test'],
      clientID: 'nixie-shed',
      untilMs: 9,
    },
    'signIn',
  ],
])('it refuses a sign-in with %s, and names the field', (_name, signIn, field) => {
  expect(() => parseSitesPayload('secrets.sites-changed', { signIn })).toThrowWithMessage(
    UnreadableEventError,
    `secrets.sites-changed has no usable ${field}`,
  );
});
