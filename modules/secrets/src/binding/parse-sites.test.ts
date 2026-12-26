import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { isBoundSite } from './is-bound-site.ts';
import { listBindings } from './list-bindings.ts';
import { parseSites } from './parse-sites.ts';

function setupTest() {
  const given = {
    origins: ['https://mail.test'],
    methods: ['GET'],
    placement: { kind: 'basic', user: 'ana' },
  };

  return {
    given,
    parseSuffix: (suffix: string) => parseSites({ ...given, hostSuffixes: [suffix] }),
  };
}

test.each([
  ['a host below the suffix', 'https://files-7.api.example.com/a', true],
  ['the bare host after the dot', 'https://api.example.com/a', false],
  ['a host that only ends in the same letters', 'https://evilapi.example.com/a', false],
  ['plain http', 'http://files-7.api.example.com/a', false],
  ['another port', 'https://files-7.api.example.com:8443/a', false],
  ['the exact site', 'https://mail.test/a', true],
])('it decides %s', (_name, url, isBound) => {
  const ctx = setupTest();
  const [binding] = listBindings(ctx.parseSuffix('.api.example.com'));

  invariant(binding);

  expect(isBoundSite(binding, new URL(url))).toBe(isBound);
});

test.each(['.co.uk', '.example.com', '.s3.amazonaws.com', 'api.example.com', '.API.example.com'])(
  'it refuses the suffix %s, which can reach more than one owner or is badly written',
  (suffix) => {
    const ctx = setupTest();

    expect(() => ctx.parseSuffix(suffix)).toThrow('below one registered domain');
  },
);

test.each([
  ['a site with a path', { origins: ['https://mail.test/in'] }],
  ['no site at all', { origins: [] }],
])('it refuses a binding with %s', (_name, change) => {
  const ctx = setupTest();

  expect(() => parseSites({ ...ctx.given, ...change })).toThrow();
});

test('it refuses a plain http site for a secret that is typed into a page', () => {
  const ctx = setupTest();
  const change = { origins: ['http://192.168.1.20'], placement: { kind: 'typed' } };

  expect(() => parseSites({ ...ctx.given, ...change })).toThrow('only to a page at https://host');
});

test('it refuses a secret that is typed at every host under a suffix', () => {
  const ctx = setupTest();
  const change = { hostSuffixes: ['.login.shop.test'], placement: { kind: 'typed' } };

  expect(() => parseSites({ ...ctx.given, ...change })).toThrow('names each page’s site in full');
});

test('it keeps a site for sockets beside the page of a secret that is typed', () => {
  const ctx = setupTest();
  const origins = ['https://mail.test', 'wss://mail.test'];
  const parsed = parseSites({ ...ctx.given, origins, placement: { kind: 'typed' } });

  expect(parsed).toMatchObject({ origins });
});

// The network says at each request whether a secret may go to a plain one.
test.each(['wss://mail.test', 'http://192.168.1.20:8080', 'ws://localhost:9000'])(
  'it keeps the site %s',
  (site) => {
    const ctx = setupTest();

    expect(parseSites({ ...ctx.given, origins: [site] })).toMatchObject({ origins: [site] });
  },
);

test('it keeps a value with parts that goes where the approved action says', () => {
  const parts = {
    serial: { hide: 'as-text' },
    pin: { hide: 'as-lone-digits' },
    shelf: { hide: 'never' },
  };

  const sites = {
    approvedByAction: true,
    placement: { kind: 'typed', noun: 'gate pass', parts, whileTyped: 'hold-tab' },
  };

  expect(parseSites(sites)).toMatchObject(sites);
});

test.each([
  ['no parts', {}],
  ['an empty list of parts', { parts: {} }],
  ['a part whose name is no plain word', { parts: { 'the pin': { hide: 'as-text' } } }],
  ['a part that says nothing of how logs hide it', { parts: { pin: {} } }],
  ['a part hidden in a way that nixie doesn’t know', { parts: { pin: { hide: 'sometimes' } } }],
])('it refuses a value with %s that goes where the approved action says', (_name, change) => {
  const sites = { approvedByAction: true, placement: { kind: 'typed', ...change } };

  expect(() => parseSites(sites)).toThrow();
});

test('it keeps a list of bindings that place one key differently', () => {
  const ctx = setupTest();

  const other = {
    origins: ['https://files.test'],
    methods: ['PUT'],
    placement: { kind: 'query', name: 'key' },
  };

  expect(parseSites([ctx.given, other])).toMatchObject([ctx.given, other]);
});

test.each([
  ['is also typed into a page', { kind: 'typed' }],
  ['also goes to a token site as a client secret', { kind: 'client' }],
])('it refuses a list for a key that %s', (_name, placement) => {
  const ctx = setupTest();
  const other = { origins: ['https://files.test'], methods: [], placement };

  expect(() => parseSites([ctx.given, other])).toThrow('never sent');
});

test('it refuses a list that gives one value two lists of parts, and an empty list', () => {
  const shop = { origins: ['https://shop.test'], methods: [] };

  expect(() =>
    parseSites([
      { ...shop, placement: { kind: 'typed', parts: { serial: { hide: 'as-text' } } } },
      { ...shop, placement: { kind: 'typed', parts: { serial: { hide: 'never' } } } },
    ]),
  ).toThrow('one list of parts');

  expect(() => parseSites([])).toThrow('name a site');
});
