import { expect, test } from 'bun:test';
import { isPlainHTTP } from './is-plain-http.ts';

test.each([
  ['http://192.168.1.20:8080', true],
  ['http://fern.home.test', true],
  ['https://fern.test', false],
  ['http://127.0.0.1:8080', false],
  ['http://localhost:8080', false],
  ['http://[::1]:8080', false],
])('it reads whether the network could see a key sent to %s', (origin, isPlain) => {
  expect(isPlainHTTP(origin)).toBe(isPlain);
});
