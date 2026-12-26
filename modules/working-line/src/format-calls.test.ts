import { expect, test } from 'bun:test';
import { formatCalls } from './format-calls.ts';

test('it writes one line for each call, with what came back when it ended', () => {
  const text = formatCalls(
    [
      { name: 'seeds_find', input: '{"kind":"pea"}', outcome: 'done', result: 'two packets' },
      { name: 'beds_dig', input: '{"bed":"north"}', outcome: 'done', result: null },
    ],
    () => null,
  );

  expect(text).toBe('seeds_find {"kind":"pea"} done two packets\nbeds_dig {"bed":"north"} done');
});

test('it shows what it may of the input of a call that still runs', () => {
  const text = formatCalls(
    [
      { name: 'beds_dig', input: '{"bed":"north","code":"4412"}', outcome: null, result: null },
      { name: 'seeds_find', input: '{"kind":"pea"}', outcome: 'done', result: 'two packets' },
    ],
    (toolName, input) => `${toolName} may show ${input.length} characters`,
  );

  expect(text).toBe(
    'beds_dig beds_dig may show 29 characters\nseeds_find {"kind":"pea"} done two packets',
  );
});

test.each([
  ['may show none of its input', '{"code":"4412"}'],
  ['has an input that was forgotten', null],
])('it names a call that still runs by its tool alone when it %s', (_case, input) => {
  const text = formatCalls(
    [{ name: 'locker_write', input, outcome: null, result: null }],
    () => null,
  );

  expect(text).toBe('locker_write');
});

test('it cuts the input of a call that still runs to 510 bytes, and never inside a character', () => {
  const text = formatCalls(
    [{ name: 'sky_look', input: '☂'.repeat(600), outcome: null, result: null }],
    (_toolName, input) => input,
  );

  expect(text).toBe(`sky_look ${'☂'.repeat(170)}`);
});

test.each(['refused', 'failed', 'unknown'] as const)(
  'it names a %s call by its tool and outcome alone, because nothing marks a secret in its words',
  (outcome) => {
    const text = formatCalls(
      [{ name: 'locker_write', input: '{"code":"4412"}', outcome, result: 'the code is 4411 now' }],
      (_toolName, input) => input,
    );

    expect(text).toBe(`locker_write ${outcome}`);
  },
);

test('it names a call whose words were forgotten by its tool and outcome alone', () => {
  const text = formatCalls(
    [{ name: 'seeds_find', input: null, outcome: 'done', result: null }],
    () => null,
  );

  expect(text).toBe('seeds_find done');
});

test('it cuts the input and the result to 510 bytes each, and never inside a character', () => {
  const text = formatCalls(
    [{ name: 'sky_look', input: '☂'.repeat(600), outcome: 'done', result: '☀'.repeat(600) }],
    () => null,
  );

  expect(text).toBe(`sky_look ${'☂'.repeat(170)} done ${'☀'.repeat(170)}`);
});
