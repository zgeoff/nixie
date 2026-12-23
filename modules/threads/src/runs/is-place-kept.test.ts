import { expect, test } from 'bun:test';
import { isPlaceKept } from './is-place-kept.ts';

test.each([
  { kind: 'done', isKept: true },
  { kind: 'asked', isKept: true },
  { kind: 'sending', isKept: true },
  { kind: 'rejected', isKept: true },
  { kind: 'invalid', isKept: false },
  { kind: 'unreachable', isKept: false },
  { kind: 'denied', isKept: false },
  { kind: 'refused', isKept: false },
  { kind: 'failed', isKept: false },
] as const)('it answers $isKept for an action that ends $kind', (row) => {
  expect(isPlaceKept({ kind: row.kind })).toBe(row.isKept);
});

test('it gives back the place of an action that an earlier no refused', () => {
  expect(isPlaceKept({ kind: 'rejected', earlierShortID: 'k3f9' })).toBe(false);
});
