import { expect, test } from 'bun:test';
import { connectInput } from './connect-input.ts';

function setupTest() {
  return {
    given: {
      server: 'orchard',
      url: 'https://orchard.example/mcp',
      key: 'pear-pear-pear',
    },
  };
}

test('it reads its own answer as the same again', () => {
  const ctx = setupTest();

  const read = connectInput.parse({
    ...ctx.given,
    url: 'HTTPS://ORCHARD.example:443/a/../mcp',
    about: ' The old orchard. ',
    within: '10.4.7.9/8',
  });

  expect([read, connectInput.parse(read)]).toStrictEqual([
    { ...ctx.given, about: 'The old orchard.', within: '10.0.0.0/8' },
    { ...ctx.given, about: 'The old orchard.', within: '10.0.0.0/8' },
  ]);
});

test('it leaves out a description and a range that hold nothing', () => {
  const ctx = setupTest();

  expect(connectInput.parse({ ...ctx.given, about: ' ', within: ' ' })).toStrictEqual(ctx.given);
});

test.each([
  ['both a key and a sign-in', { signIn: { clientID: 'nixie-orchard', scopes: [] } }, 'signIn'],
  ['neither a key nor a sign-in', { key: undefined }, 'key'],
  ['a key in the description', { about: 'Opens with pear-pear-pear.' }, 'about'],
  ['a description of two lines', { about: 'one\ntwo' }, 'about'],
  ['a description that is too long', { about: 'x'.repeat(201) }, 'about'],
  ['a range of this machine', { within: '127.0.0.0/8' }, 'within'],
  [
    'a range beside an address with no https',
    { url: 'http://localhost:8080/mcp', within: '10.0.0.0/8' },
    'within',
  ],
  [
    'a range beside such an address in capitals',
    { url: 'HTTP://LOCALHOST:8080/mcp', within: '10.0.0.0/8' },
    'within',
  ],
  ['a range of this machine in IPv6', { within: '0:0:0:0:0:0:0:1/128' }, 'within'],
  [
    'a scope of two words',
    { key: undefined, signIn: { clientID: 'nixie-orchard', scopes: ['a b'] } },
    'signIn',
  ],
  [
    'a client ID with a space',
    { key: undefined, signIn: { clientID: 'a b', scopes: [] } },
    'signIn',
  ],
])('it refuses %s', (_name, changes, field) => {
  const ctx = setupTest();
  const issues = connectInput.safeParse({ ...ctx.given, ...changes }).error?.issues ?? [];

  expect(issues.map((issue) => issue.path[0])).toStrictEqual([field]);
});

test('it lets a change leave out the key', () => {
  const read = connectInput.safeParse({
    server: 'orchard',
    url: 'https://orchard.example/mcp',
    replaces: true,
  });

  expect(read.success).toBe(true);
});
