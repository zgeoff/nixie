import { expect, test } from 'bun:test';
import { pickPlaceGate } from './pick-place-gate';
import type { PlaceEntry } from './types';

test.each([
  ['act', false, 'passkey'],
  ['read', false, 'open'],
  ['known', false, 'open'],
  ['blocked', false, 'open'],
  ['read', true, 'passkey'],
  ['blocked', true, 'open'],
] as const)('it gates an add at %s with subdomains %p as %s', (trust, subdomains, status) => {
  const gate = pickPlaceGate([], {
    kind: 'add',
    key: { kind: 'site', domain: 'example.org', subdomains },
    trust,
  });

  expect(gate).toStrictEqual({ status });
});

test.each([
  ['known', 'act', 'passkey'],
  ['read', 'act', 'passkey'],
  ['blocked', 'known', 'passkey'],
  ['blocked', 'read', 'passkey'],
  ['known', 'read', 'open'],
  ['act', 'read', 'open'],
  ['read', 'blocked', 'open'],
  ['act', 'act', 'open'],
] as const)('it gates a change from %s to %s as %s', (from, to, status) => {
  const entry: PlaceEntry = {
    placeID: 'a',
    shortID: 'a',
    key: { kind: 'site', domain: 'example.org', subdomains: false },
    trust: from,
  };

  const gate = pickPlaceGate([entry], { kind: 'change', placeID: 'a', trust: to });

  expect(gate).toStrictEqual({ status });
});

test('it opens a rename that changes no level', () => {
  const entry: PlaceEntry = {
    placeID: 'a',
    shortID: 'a',
    key: { kind: 'site', domain: 'example.org', subdomains: false },
    trust: 'blocked',
  };

  const gate = pickPlaceGate([entry], { kind: 'change', placeID: 'a', trust: undefined });

  expect(gate).toStrictEqual({ status: 'open' });
});

test.each([
  ['act', 'open'],
  ['read', 'open'],
  ['blocked', 'passkey'],
] as const)('it gates the removal of an entry at %s as %s', (trust, status) => {
  const entry: PlaceEntry = {
    placeID: 'a',
    shortID: 'a',
    key: { kind: 'site', domain: 'example.org', subdomains: false },
    trust,
  };

  const gate = pickPlaceGate([entry], { kind: 'remove', placeID: 'a' });

  expect(gate).toStrictEqual({ status });
});

test('it refuses a removal that leaves a destination higher through another entry', () => {
  const inner: PlaceEntry = {
    placeID: 'a',
    shortID: 'a',
    key: { kind: 'site', domain: 'forms.example.org', subdomains: false },
    trust: 'known',
  };

  const outer: PlaceEntry = {
    placeID: 'b',
    shortID: 'b',
    key: { kind: 'site', domain: 'example.org', subdomains: true },
    trust: 'act',
  };

  const gate = pickPlaceGate([inner, outer], { kind: 'remove', placeID: 'a' });

  expect(gate).toStrictEqual({ status: 'refused', reason: 'raises_destination' });
});

test('it refuses a change of an unknown entry', () => {
  const gate = pickPlaceGate([], { kind: 'remove', placeID: 'zzz' });

  expect(gate).toStrictEqual({ status: 'refused', reason: 'not_found' });
});

test('it refuses a change of an entry of your own', () => {
  const entry: PlaceEntry = {
    placeID: 'a',
    shortID: 'a',
    key: { kind: 'address', address: 'me@example.org' },
    trust: 'self',
  };

  const gate = pickPlaceGate([entry], { kind: 'change', placeID: 'a', trust: 'read' });

  expect(gate).toStrictEqual({ status: 'refused', reason: 'self_entry' });
});
