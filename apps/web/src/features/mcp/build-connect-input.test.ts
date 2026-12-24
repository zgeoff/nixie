import { expect, test } from 'bun:test';
import { buildConnectInput } from './build-connect-input.ts';

function setupTest() {
  return {
    draft: {
      name: ' orchard ',
      url: 'https://orchard.example/mcp',
      about: '',
      within: ' ',
      access: 'key',
      key: '',
      clientID: '',
      scopes: '',
    } as const,
  };
}

test('it gives the key of a new server, and leaves out what was not typed', () => {
  const ctx = setupTest();

  expect(buildConnectInput({ ...ctx.draft, key: 'pear-pear-pear' }, false)).toStrictEqual({
    server: 'orchard',
    url: 'https://orchard.example/mcp',
    key: 'pear-pear-pear',
  });
});

test('it leaves an empty key out of a change, so that nixie keeps the one it has', () => {
  const ctx = setupTest();
  const draft = { ...ctx.draft, about: 'Counts trees.', within: '10.0.0.0/8' };

  expect(buildConnectInput(draft, true)).toStrictEqual({
    server: 'orchard',
    url: 'https://orchard.example/mcp',
    about: 'Counts trees.',
    within: '10.0.0.0/8',
    replaces: true,
  });
});

test('it gives each scope of a sign-in as one word, and no key', () => {
  const ctx = setupTest();

  const draft = {
    ...ctx.draft,
    access: 'sign-in',
    key: 'typed-before-the-switch',
    clientID: 'nixie-orchard',
    scopes: ' trees.read  trees.write ',
  } as const;

  expect(buildConnectInput(draft, false)).toStrictEqual({
    server: 'orchard',
    url: 'https://orchard.example/mcp',
    signIn: { clientID: 'nixie-orchard', scopes: ['trees.read', 'trees.write'] },
  });
});
