import { expect, test } from 'bun:test';
import { cutLastError } from './cut-last-error.ts';

test('it cuts an error longer than 2,000 characters, and says so', () => {
  expect([cutLastError('no such model'), cutLastError('x'.repeat(2001))]).toStrictEqual([
    'no such model',
    `${'x'.repeat(2000)} (cut)`,
  ]);
});
