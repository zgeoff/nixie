import { expect, test } from 'bun:test';
import { parseServerAddress } from './parse-server-address.ts';

test.each([
  ['https://orchard.example/mcp', 'https://orchard.example', '/mcp'],
  ['HTTPS://Orchard.Example:443/shed/../mcp', 'https://orchard.example', '/mcp'],
  ['https://orchard.example', 'https://orchard.example', '/'],
  ['http://127.1:8080/mcp', 'http://127.0.0.1:8080', '/mcp'],
])('it reads %s as one origin and path, which the request uses too', (text, origin, path) => {
  expect(parseServerAddress(text)).toStrictEqual({
    kind: 'parsed',
    address: { url: `${origin}${path}`, origin, path },
  });
});

test.each([
  'orchard.example/mcp',
  'wss://orchard.example/mcp',
  'file:///mcp',
  'https://pear@orchard.example/mcp',
  'https://:pear@orchard.example/mcp',
  'https://orchard.example/mcp?key=pear',
  'https://orchard.example/mcp?',
  'https://orchard.example/mcp#pear',
  'https://orchard.example./mcp',
  'http://orchard.example/mcp',
  'http://127.0.0.1.orchard.example/mcp',
  'http://192.168.1.20/mcp',
])('it refuses %s, and repeats no secret from it', (text) => {
  expect(parseServerAddress(text)).toStrictEqual({
    kind: 'invalid',
    reason: expect.not.stringContaining('pear'),
  });
});
