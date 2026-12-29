import { expect, test } from 'bun:test';
import { parseSourceURL } from './parse-source-url.ts';

test.each([
  ['https://tides.example', 'https://tides.example/'],
  ['HTTPS://Tides.Example:443/north.json?day=1', 'https://tides.example/north.json?day=1'],
  ['https://tides.example/a/../north.json', 'https://tides.example/north.json'],
])('it gives %s in the one form that nixie keeps and checks', (url, kept) => {
  expect(parseSourceURL(url)).toStrictEqual({ url: kept });
});

test.each([
  ['http://192.168.4.7/status', undefined, '192.168.4.7/32'],
  ['http://100.64.4.7/status', undefined, '100.64.4.7/32'],
  ['https://172.19.4.7/status', undefined, '172.19.4.7/32'],
  ['http://sensor.example/status', '10.4.6.12/24', '10.4.6.0/24'],
  ['http://127.0.0.1:8080/status', '127.0.0.1/32', '127.0.0.1/32'],
])('it keeps %s with its private range', (url, within, kept) => {
  expect(parseSourceURL(url, within)).toStrictEqual({ url, within: kept });
});

test.each([
  'http://tides.example/',
  'http://127.0.0.1/',
  'file:///etc/hosts',
  'tides.example/north.json',
  'https://user:word@tides.example/',
  'https://user@tides.example/',
  'https://tides.example/#north',
])('it refuses %s', (url) => {
  expect(parseSourceURL(url)).toBe(null);
});

test.each(['10.4.6.12/33', '8.8.8.0/24', '100.64.0.0/9'])('it refuses %s for HTTP', (range) => {
  expect(parseSourceURL('http://sensor.example/status', range)).toBeNull();
});
