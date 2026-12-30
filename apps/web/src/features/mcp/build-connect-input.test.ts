import { expect, test } from 'bun:test';
import { buildConnectInput } from './build-connect-input.ts';

function setupTest() {
  return {
    draft: {
      name: ' orchard ',
      url: 'https://orchard.example/mcp',
      about: '',
      within: ' ',
      key: '',
      clientID: 'nixie-orchard',
      scopes: '',
    },
  };
}

test('it leaves out what was not typed', () => {
  const ctx = setupTest();

  expect(buildConnectInput(ctx.draft, false)).toStrictEqual({
    server: 'orchard',
    url: 'https://orchard.example/mcp',
    signIn: { clientID: 'nixie-orchard', scopes: [] },
  });
});

test('it gives each scope as one word, and says that a change replaces the server', () => {
  const ctx = setupTest();

  const draft = {
    ...ctx.draft,
    about: 'Counts trees.',
    within: '10.0.0.0/8',
    scopes: ' trees.read  trees.write ',
  };

  expect(buildConnectInput(draft, true)).toStrictEqual({
    server: 'orchard',
    url: 'https://orchard.example/mcp',
    about: 'Counts trees.',
    within: '10.0.0.0/8',
    signIn: { clientID: 'nixie-orchard', scopes: ['trees.read', 'trees.write'] },
    replaces: true,
  });
});
