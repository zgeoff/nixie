import { expect, test } from 'bun:test';
import { buildBlockedPlaceRule } from './build-blocked-place-rule';

test('#buildBlockedPlaceRule writes the blocked places as a deny rule with only their destinations', () => {
  const rule = buildBlockedPlaceRule(['library.example.org', 'sam@example.com']);

  expect(rule).toStrictEqual({
    outcome: 'deny',
    destinations: ['library.example.org', 'sam@example.com'],
    note: 'The places you blocked.',
  });
});

test('#buildBlockedPlaceRule writes no rule when no place is blocked', () => {
  expect(buildBlockedPlaceRule([])).toBeNull();
});
