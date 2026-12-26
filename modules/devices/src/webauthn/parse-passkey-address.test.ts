import { expect, test } from 'bun:test';
import { parsePasskeyAddress } from './parse-passkey-address.ts';

test.each([
  ['https://nixie.example', { origin: 'https://nixie.example', rpID: 'nixie.example' }],
  ['https://nixie.example:8443/', { origin: 'https://nixie.example:8443', rpID: 'nixie.example' }],
  ['http://localhost:4310', { origin: 'http://localhost:4310', rpID: 'localhost' }],
])('it reads %s as an address that takes a passkey', (address, parsed) => {
  expect(parsePasskeyAddress(address)).toStrictEqual(parsed);
});

test.each([
  ['http://nixie.example'],
  ['http://127.0.0.1:4310'],
  ['https://192.168.1.20'],
  ['https://[::1]:4310'],
  ['nixie.example'],
])('it refuses %s, which no browser keeps a passkey under', (address) => {
  expect(parsePasskeyAddress(address)).toBeNull();
});
