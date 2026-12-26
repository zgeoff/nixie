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

test.each([
  { outcome: { kind: 'failed', reason: 'frost' }, isKept: false },
  { outcome: { kind: 'failed', reason: 'frost', tooLate: true }, isKept: false },
  { outcome: { kind: 'failed', reason: 'frost', mayHaveGone: true }, isKept: true },
  { outcome: { kind: 'done', sent: null, confirmedBy: null }, isKept: true },
  { outcome: { kind: 'unknown', attempts: 3 }, isKept: true },
  { outcome: { kind: 'abandoned', by: 'owner' }, isKept: true },
  { outcome: { kind: 'abandoned', by: 'stop', mayHaveGone: true }, isKept: true },
] as const)('it answers $isKept for an action whose send ended as $outcome', (row) => {
  expect(isPlaceKept({ kind: 'sent', outcome: row.outcome })).toBe(row.isKept);
});

test('it gives back the place of an action that an earlier no refused', () => {
  expect(isPlaceKept({ kind: 'rejected', earlierShortID: 'k3f9' })).toBe(false);
});

test.each([
  { hasBegun: true, isKept: true },
  { hasBegun: false, isKept: false },
])('it answers $isKept for an action called off with hasBegun $hasBegun', (row) => {
  expect(isPlaceKept({ kind: 'stopped', hasBegun: row.hasBegun })).toBe(row.isKept);
});
