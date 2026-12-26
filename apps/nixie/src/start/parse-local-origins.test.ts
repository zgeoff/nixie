import { expect, test } from 'bun:test';
import { parseLocalOrigins } from './parse-local-origins.ts';

test.each([
  ['http://localhost:11434', ['http://localhost:11434']],
  ['http://localhost:11434, https://shed.test', ['http://localhost:11434', 'https://shed.test']],
  [' , ', []],
])('it reads the origins in %p', (text, origins) => {
  expect(parseLocalOrigins(text)).toStrictEqual(origins);
});

test.each([
  'localhost:11434',
  'http://localhost:11434/',
  'http://localhost:11434/v1',
  'http://localhost:80',
  'ws://localhost:11434',
  'http://ana@localhost',
])('it refuses %p', (text) => {
  expect(parseLocalOrigins(text)).toBeNull();
});
