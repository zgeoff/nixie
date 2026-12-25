import { expect, test } from 'bun:test';
import { hasExplicitPort } from './has-explicit-port.ts';

test.each([
  ['https://tides.test/a', false],
  ['https://tides.test:443/a', true],
  ['http://tides.test:80', true],
  ['https://tides.test:8443', true],
  ['https://user:80@tides.test/', false],
  ['https://[2001:db8::1]/', false],
  ['https://[2001:db8::1]:443/', true],
  ['https://tides.test/a:80', false],
])('it says whether %s names its port: %p', (url, expected) => {
  expect(hasExplicitPort(url)).toBe(expected);
});
