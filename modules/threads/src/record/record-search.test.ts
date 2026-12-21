import { expect, test } from 'bun:test';
import { RECORD_SEARCH } from './record-search.ts';

test.each([
  ['a text', { type: 'threads.text', value: { text: 'water the basil' } }, 'water the basil'],
  [
    'a text written with no type beside it',
    { value: { text: 'water the basil' } },
    'water the basil',
  ],
  [
    'a typed value with a text field',
    { type: 'jobs.memo', value: { text: 'the gate code' } },
    null,
  ],
] as const)('it gives the words of %s as a delivered message', (_name, payload, expected) => {
  const delivered = RECORD_SEARCH.declarations.find((one) => one.kind === 'threads.delivered');

  expect(delivered?.keywords?.(payload)).toBe(expected);
});
