import { expect, test } from 'bun:test';
import { toServerAddress } from './to-server-address.ts';

test('it splits an address into its origin and its path, and keeps the range', () => {
  expect(toServerAddress('https://garden.example:8443/tools/mcp', '10.2.0.0/16')).toStrictEqual({
    url: 'https://garden.example:8443/tools/mcp',
    origin: 'https://garden.example:8443',
    path: '/tools/mcp',
    within: '10.2.0.0/16',
  });
});
