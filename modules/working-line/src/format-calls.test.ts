import { expect, test } from 'bun:test';
import { formatCalls } from './format-calls.ts';

test('it writes one line for each call, with what came back when it ended', () => {
  const text = formatCalls([
    { name: 'seeds_find', input: '{"kind":"pea"}', outcome: 'done', result: 'two packets' },
    { name: 'beds_dig', input: '{"bed":"north"}', outcome: null, result: null },
  ]);

  expect(text).toBe('seeds_find {"kind":"pea"} done two packets\nbeds_dig {"bed":"north"}');
});

test('it names a private call by its tool and outcome alone', () => {
  const text = formatCalls([{ name: 'seeds_find', input: null, outcome: 'done', result: null }]);

  expect(text).toBe('seeds_find done');
});

test('it cuts the input and the result to 510 bytes each, and never inside a character', () => {
  const text = formatCalls([
    { name: 'sky_look', input: '☂'.repeat(600), outcome: 'done', result: '☀'.repeat(600) },
  ]);

  expect(text).toBe(`sky_look ${'☂'.repeat(167)} done ${'☀'.repeat(168)}`);
});
