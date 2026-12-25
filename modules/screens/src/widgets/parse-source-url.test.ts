import { expect, test } from 'bun:test';
import { parseSourceURL } from './parse-source-url.ts';

test.each([
  ['https://tides.example', 'https://tides.example/'],
  ['HTTPS://Tides.Example:443/north.json?day=1', 'https://tides.example/north.json?day=1'],
  ['https://tides.example/a/../north.json', 'https://tides.example/north.json'],
])('it gives %s in the one form that nixie keeps and checks', (url, kept) => {
  expect(parseSourceURL(url)).toBe(kept);
});

test.each([
  'http://tides.example/',
  'file:///etc/hosts',
  'tides.example/north.json',
  'https://user:word@tides.example/',
  'https://user@tides.example/',
  'https://tides.example/#north',
])('it refuses %s', (url) => {
  expect(parseSourceURL(url)).toBe(null);
});
