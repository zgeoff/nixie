import { expect, test } from 'bun:test';
import { connectInput } from './connect-input.ts';

function setupTest() {
  return {
    given: {
      server: 'orchard',
      url: 'https://orchard.example/mcp',
      signIn: { clientID: 'nixie-orchard', scopes: ['trees.read'] },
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
  ['http://192.168.4.12:8100/mcp', undefined, '192.168.4.12/32'],
  ['http://orchard.example/mcp', '192.168.4.12/24', '192.168.4.0/24'],
])('it connects %s using a key in the private network %p', (url, within, expected) => {
  expect(
    connectInput.parse({ server: 'orchard', url, within, key: 'orchard-token' }),
  ).toStrictEqual({
    server: 'orchard',
    url,
    within: expected,
    key: 'orchard-token',
  });
});

test.each([
  ['no way to sign in', { signIn: undefined }, 'signIn'],
  ['both a key and sign-in details', { key: 'orchard-token' }, 'signIn'],
  ['plain http with no network', { url: 'http://orchard.example/mcp' }, 'url'],
  ['plain http at a public IP address', { url: 'http://8.8.8.8/mcp' }, 'url'],
  ['plain http at a loopback address without a range', { url: 'http://127.0.0.1/mcp' }, 'url'],
  ['a description of two lines', { about: 'one\ntwo' }, 'about'],
  ['a description that is too long', { about: 'x'.repeat(201) }, 'about'],
  ['a range of this machine', { within: '127.0.0.0/8' }, 'within'],
  ['a range of this machine in IPv6', { within: '0:0:0:0:0:0:0:1/128' }, 'within'],
  ['a scope of two words', { signIn: { clientID: 'nixie-orchard', scopes: ['a b'] } }, 'signIn'],
  ['a client ID with a space', { signIn: { clientID: 'a b', scopes: [] } }, 'signIn'],
])('it refuses %s', (_name, changes, field) => {
  const ctx = setupTest();
  const issues = connectInput.safeParse({ ...ctx.given, ...changes }).error?.issues ?? [];

  expect(issues.map((issue) => issue.path[0])).toStrictEqual([field]);
});
