import { expect, test } from 'bun:test';
import { toServerAddress } from './to-server-address.ts';

test('it splits an address into its origin and its path', () => {
  expect(toServerAddress('https://orchard.example:8443/shed/mcp')).toStrictEqual({
    url: 'https://orchard.example:8443/shed/mcp',
    origin: 'https://orchard.example:8443',
    path: '/shed/mcp',
  });
});
