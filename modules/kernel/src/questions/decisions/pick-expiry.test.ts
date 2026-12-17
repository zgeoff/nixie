import { expect, test } from 'bun:test';
import { pickExpiry } from './pick-expiry.ts';

test.each([
  { name: 'no source', operationAtMs: null, policyAtMs: null, expected: null },
  {
    name: 'only the operation',
    operationAtMs: 5000,
    policyAtMs: null,
    expected: { atMs: 5000, source: 'operation' },
  },
  {
    name: 'only the policy',
    operationAtMs: null,
    policyAtMs: 7000,
    expected: { atMs: 7000, source: 'policy' },
  },
  {
    name: 'an earlier policy',
    operationAtMs: 9000,
    policyAtMs: 4000,
    expected: { atMs: 4000, source: 'policy' },
  },
  {
    name: 'an earlier operation',
    operationAtMs: 3000,
    policyAtMs: 8000,
    expected: { atMs: 3000, source: 'operation' },
  },
  {
    name: 'a tie',
    operationAtMs: 6000,
    policyAtMs: 6000,
    expected: { atMs: 6000, source: 'operation' },
  },
  {
    name: 'an operation deadline at zero',
    operationAtMs: 0,
    policyAtMs: null,
    expected: { atMs: 0, source: 'operation' },
  },
])('#pickExpiry picks the earlier source with $name', (row) => {
  expect(
    pickExpiry({ operationAtMs: row.operationAtMs, policyAtMs: row.policyAtMs }),
  ).toStrictEqual(row.expected);
});
