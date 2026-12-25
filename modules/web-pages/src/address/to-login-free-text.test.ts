import { expect, test } from 'bun:test';
import { toLoginFreeText } from './to-login-free-text.ts';

test.each([
  ['a name and a password', 'https://gate:marrow@tides.test/a', 'https://tides.test/a'],
  ['a name alone', 'http://gate@tides.test', 'http://tides.test'],
  ['a password with an @', 'https://gate:mar@row@tides.test/', 'https://tides.test/'],
  ['a name that reads like a site', 'https://quay.test@tides.test/', 'https://tides.test/'],
  ['a port that has to stay', 'https://gate@tides.test:443/a', 'https://tides.test:443/a'],
  ['backslashes', String.raw`https:\\gate@tides.test/`, String.raw`https:\\tides.test/`],
  ['no slashes', 'https:gate@tides.test/', 'https:tides.test/'],
  ['a line break inside', 'htt\nps://gate:mar\nrow@tides.test/', 'https://tides.test/'],
  ['a control character first', '\u0001 https://gate@tides.test/', '\u0001 https://tides.test/'],
  ['a port that no URL has', 'https://gate:marrow@tides.test:99999/', 'https://tides.test:99999/'],
  ['another scheme', 'ftp://gate:marrow@tides.test/a', 'ftp://tides.test/a'],
])('it takes the login out of an address with %s', (_, text, expected) => {
  expect(toLoginFreeText(text)).toBe(expected);
});

test.each([
  'https://tides.test/@gate',
  'https://tides.test?to=gate@quay.test',
  'https://tides.test#gate@quay.test',
  'https://tides.test/?key=hu\tsh',
  'mailto:gate@tides.test',
  'gate@tides.test',
])('it leaves %p as it is', (text) => {
  expect(toLoginFreeText(text)).toBe(text);
});
