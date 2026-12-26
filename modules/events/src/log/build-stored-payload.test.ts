import { expect, test } from 'bun:test';
import { buildStoredPayload } from './build-stored-payload.ts';

test.each([
  ['negative zero', { value: -0 }, { value: 0 }],
  [
    'nested values',
    { list: [1, 'x', null, { deep: true }] },
    { list: [1, 'x', null, { deep: true }] },
  ],
])('#buildStoredPayload stores %s as a rebuild reads it', (_name, payload, stored) => {
  expect(buildStoredPayload(payload)).toStrictEqual(stored);
});
