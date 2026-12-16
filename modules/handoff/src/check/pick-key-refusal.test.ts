import { expect, test } from 'bun:test';
import { pickKeyRefusal } from './pick-key-refusal';

test.each([
  {
    name: 'no stored key',
    facts: { presentCount: 0, mismatchedCount: 0, unaccountedCount: 0 },
    code: 'key-store-empty',
  },
  {
    name: 'a key it cannot open',
    facts: { presentCount: 3, mismatchedCount: 1, unaccountedCount: 0 },
    code: 'key-mismatch',
  },
  {
    name: 'a key gone with no forget',
    facts: { presentCount: 3, mismatchedCount: 0, unaccountedCount: 2 },
    code: 'key-rows-missing',
  },
])('it refuses $name with $code', (row) => {
  expect(pickKeyRefusal(row.facts)).toStrictEqual({
    kind: 'refused',
    code: row.code,
    reason: expect.any(String),
  });
});

test('it accepts stored keys that all open, with every gone key accounted for', () => {
  expect(pickKeyRefusal({ presentCount: 3, mismatchedCount: 0, unaccountedCount: 0 })).toBeNull();
});
