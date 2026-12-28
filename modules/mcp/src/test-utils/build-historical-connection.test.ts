import { expect, test } from 'bun:test';
import { buildHistoricalConnection } from './build-historical-connection.ts';

test('it builds a server connection with no connecting action', () => {
  expect(
    buildHistoricalConnection({
      name: 'orchard',
      url: 'HTTPS://Orchard.example/mcp',
      about: 'Counts trees.',
      clientID: 'nixie-orchard',
      scopes: ['trees.read'],
    }),
  ).toStrictEqual({
    name: 'orchard',
    about: 'Counts trees.',
    connectedBy: null,
    address: {
      url: 'https://orchard.example/mcp',
      origin: 'https://orchard.example',
      path: '/mcp',
      within: null,
    },
    access: {
      clientID: 'nixie-orchard',
      scopes: ['trees.read'],
      keepsSignIn: false,
    },
  });
});
