import { expect, test } from 'bun:test';
import { parseFetchRequest } from './parse-fetch-request.ts';

test('it reads when the fetch was asked for', () => {
  expect(parseFetchRequest('{"format":1,"askedAtMs":1700}')).toBe(1700);
});

test.each([
  ['a request cut short', '{"format":1,"asked'],
  ['another format', '{"format":2,"askedAtMs":1700}'],
])('it reads no time from %s', (_name, text) => {
  expect(parseFetchRequest(text)).toBeNull();
});
