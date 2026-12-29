import { expect, test } from 'bun:test';
import { parseHop } from './parse-hop.ts';

test.each([
  ['http://192.168.4.7/today', '/tomorrow', 'http://192.168.4.7/tomorrow'],
  ['https://tides.example/today', '/tomorrow', 'https://tides.example/tomorrow'],
  ['https://tides.example/today', 'https://TIDES.example:443/a b', 'https://tides.example/a%20b'],
])('it follows a redirect from %s to %s on the same origin', (from, location, url) => {
  expect(parseHop(from, location, () => null)).toStrictEqual({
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
