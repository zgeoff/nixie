import { expect, test } from 'bun:test';
import { hasForgedCall } from './has-forged-call.ts';

test.each([
  ['the first calls', [{ operation: 'beds.read', count: 1 }], [], false],
  [
    'a call after one that still waits',
    [
      { operation: 'beds.read', count: 1 },
      { operation: 'beds.read', count: 3 },
    ],
    [{ operation: 'beds.read', count: 2 }],
    false,
  ],
  ['a function that the code does not name', [{ operation: 'mail.send', count: 1 }], [], true],
  ['a count that skips one', [{ operation: 'beds.read', count: 2 }], [], true],
  ['a count below 1', [{ operation: 'beds.read', count: 0 }], [], true],
  [
    'a call that was heard before',
    [{ operation: 'beds.read', count: 1 }],
    [{ operation: 'beds.read', count: 1 }],
    true,
  ],
])('it judges %s', (_what, calls, heard, isForged) => {
  expect(hasForgedCall(calls, heard, ['beds.read'])).toBe(isForged);
});
