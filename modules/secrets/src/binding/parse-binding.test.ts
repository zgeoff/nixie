import { expect, test } from 'bun:test';
import { isBoundSite } from './is-bound-site.ts';
import { parseBinding } from './parse-binding.ts';

function setupTest() {
  const given = {
    origins: ['https://mail.test'],
    methods: ['GET'],
    placement: { kind: 'basic', user: 'ana' },
  };

  return {
    given,
    parseSuffix: (suffix: string) => parseBinding({ ...given, hostSuffixes: [suffix] }),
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

  expect(isBoundSite(ctx.parseSuffix('.api.example.com'), new URL(url))).toBe(isBound);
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

  expect(() => parseBinding({ ...ctx.given, ...change })).toThrow();
});

test('it refuses a plain http site for a secret that is typed into a page', () => {
  const ctx = setupTest();
  const change = { origins: ['http://192.168.1.20'], placement: { kind: 'typed' } };

  expect(() => parseBinding({ ...ctx.given, ...change })).toThrow('only to a page at https://host');
});

test('it keeps a site for sockets beside the page of a secret that is typed', () => {
  const ctx = setupTest();
  const origins = ['https://mail.test', 'wss://mail.test'];

  expect(
    parseBinding({ ...ctx.given, origins, placement: { kind: 'typed' } }).origins,
  ).toStrictEqual(origins);
});

// The network says at each request whether a secret may go to a plain one.
test.each(['wss://mail.test', 'http://192.168.1.20:8080', 'ws://localhost:9000'])(
  'it keeps the site %s',
  (site) => {
    const ctx = setupTest();

    expect(parseBinding({ ...ctx.given, origins: [site] }).origins).toStrictEqual([site]);
  },
);
