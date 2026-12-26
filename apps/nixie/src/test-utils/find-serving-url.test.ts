import { expect, test } from 'bun:test';
import { findServingURL } from './find-serving-url.ts';

test('it finds the address among the other lines of a start', () => {
  const url = findServingURL([
    '{"time":"2031-03-03T09:00:00.000Z","event":"nixie.running"}',
    '{"time":"2031-03-03T09:00:00.000Z","event":"nixie.serving","url":"http://localhost:4100"}',
  ]);

  expect(url).toBe('http://localhost:4100');
});

test('it returns null before a start serves', () => {
  expect(
    findServingURL(['{"time":"2031-03-03T09:00:00.000Z","event":"nixie.running"}']),
  ).toBeNull();
});
