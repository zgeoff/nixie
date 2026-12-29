import { expect, test } from 'bun:test';
import { parseServerAddress } from './parse-server-address.ts';

test.each([
  ['https://orchard.example/mcp', 'https://orchard.example/mcp'],
  ['HTTPS://Orchard.Example:443/shed/../mcp', 'https://orchard.example/mcp'],
  ['https://orchard.example', 'https://orchard.example/'],
  ['https://127.1:8443/mcp', 'https://127.0.0.1:8443/mcp'],
  ['http://orchard.example/mcp', 'http://orchard.example/mcp'],
  ['http://localhost:8080/mcp', 'http://localhost:8080/mcp'],
  ['HTTP://127.1:8080/mcp', 'http://127.0.0.1:8080/mcp'],
])('it reads %s in the one form that nixie uses, and reads that form as itself', (text, url) => {
  expect([parseServerAddress(text), parseServerAddress(url)]).toStrictEqual([
    { kind: 'parsed', url },
    { kind: 'parsed', url },
  ]);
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
  'https://pear.example./mcp',
  'https://pear.example:0/mcp',
])('it refuses %s, and repeats no secret from it', (text) => {
  const parsed = parseServerAddress(text);

  expect(parsed.kind).toBe('invalid');
  expect(JSON.stringify(parsed)).not.toContain('pear');
});
