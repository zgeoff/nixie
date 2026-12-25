import { expect, test } from 'bun:test';
import { parseHop } from './parse-hop.ts';

test.each([
  ['/tomorrow', 'https://tides.example/tomorrow'],
  ['https://TIDES.example:443/a b', 'https://tides.example/a%20b'],
])('it goes on to %s on the same site', (location, url) => {
  expect(parseHop('https://tides.example/today', location, () => null)).toStrictEqual({
    kind: 'hop',
    url,
  });
});

test.each([
  'https://weeds.example/today',
  'http://tides.example/today',
  'https://tides.example:8443/today',
  'https://tides.example@weeds.example/',
  '//weeds.example/today',
  'https://you:key@tides.example/',
  'http://[',
])('it refuses to go on to %s', (location) => {
  expect(parseHop('https://tides.example/today', location, () => null).kind).toBe('refused');
});

test('it scans the address that it then asks for, and refuses one that holds a secret', () => {
  const scanned: string[] = [];

  const hop = parseHop('https://tides.example/today', '/A B?key=1', (text) => {
    scanned.push(text);

    return 'found';
  });

  expect([hop.kind, scanned]).toStrictEqual(['refused', ['https://tides.example/A%20B?key=1']]);
});
