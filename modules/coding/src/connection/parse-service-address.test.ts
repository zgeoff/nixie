import { expect, test } from 'bun:test';
import { parseServiceAddress } from './parse-service-address.ts';

test.each([
  { text: 'https://coding.example', url: 'https://coding.example' },
  { text: 'https://coding.example/', url: 'https://coding.example' },
  { text: 'https://coding.example/mcp', url: 'https://coding.example' },
  { text: 'https://coding.example/garden/mcp/', url: 'https://coding.example/garden' },
])('it reads $text as the service at $url', (row) => {
  expect(parseServiceAddress(row.text)).toStrictEqual({
    kind: 'parsed',
    url: row.url,
    origin: 'https://coding.example',
  });
});

test.each([
  'http://coding.example',
  'coding.example',
  'https://robin:pear@coding.example',
  'https://coding.example/?key=pear',
])('it takes no service at %s', (text) => {
  expect(parseServiceAddress(text)).toMatchObject({ kind: 'invalid' });
});
