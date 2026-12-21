import { expect, test } from 'bun:test';
import { buildWAVBytes } from './build-wav-bytes.ts';

test('it builds a RIFF header and 16,000 bytes of data for each second', () => {
  const bytes = buildWAVBytes(2);

  expect([String.fromCodePoint(...bytes.subarray(0, 4)), bytes.length]).toStrictEqual([
    'RIFF',
    44 + 32_000,
  ]);
});
