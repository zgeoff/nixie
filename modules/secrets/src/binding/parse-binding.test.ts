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

test.each(['http://mail.test', 'ws://mail.test'])(
  'it refuses the site %s, because a secret goes only over https or wss',
  (site) => {
    const ctx = setupTest();

    expect(() => parseBinding({ ...ctx.given, origins: [site] })).toThrow('https://host');
  },
);

test('it keeps a wss site', () => {
  const ctx = setupTest();

  expect(parseBinding({ ...ctx.given, origins: ['wss://mail.test'] }).origins).toStrictEqual([
    'wss://mail.test',
  ]);
});
