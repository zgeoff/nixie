import { expect, test } from 'bun:test';
import { isSecretInText } from './is-secret-in-text.ts';

test.each([
  ['the path', 'https://shed.example/Turnip-Row-7/mcp'],
  ['the path, percent-encoded', 'https://shed.example/%54urnip%2dRow%2D7/mcp'],
  ['the query', 'https://shed.example/mcp?key=Turnip-Row-7'],
  ['the fragment', 'https://shed.example/mcp#Turnip-Row-7'],
  ['the user part', 'https://Turnip-Row-7@shed.example/mcp'],
  ['the password', 'https://me:Turnip%2DRow-7@shed.example/mcp'],
  ['the host, in small letters', 'https://turnip-row-7.shed.example/mcp'],
  ['the host, in capitals', 'https://TURNIP-ROW-7.shed.example/mcp'],
])('it finds a secret in %s of an address', (_part, address) => {
  expect(isSecretInText('Turnip-Row-7', address, { isAddress: true })).toBe(true);
});

test.each([
  ['an address without it', 'https://shed.example/turnips/mcp', { isAddress: true }],
  ['a text that is no address, in other letters', 'turnip-row-7', {}],
])('it finds no secret in %s', (_name, text, options) => {
  expect(isSecretInText('Turnip-Row-7', text, options)).toBe(false);
});
