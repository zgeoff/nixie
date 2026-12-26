import { expect, test } from 'bun:test';
import { toServerAddress } from './to-server-address.ts';
import { toServerContact } from './to-server-contact.ts';

test.each([
  [null, 'https://garden.example'],
  ['10.2.0.0/16', { origin: 'https://garden.example', within: '10.2.0.0/16' }],
])('it names the place of a server in the range %p', (within, contact) => {
  expect(toServerContact(toServerAddress('https://garden.example/mcp', within))).toStrictEqual(
    contact,
  );
});
