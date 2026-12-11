import { expect, test } from 'bun:test';
import type { PlaceWrite } from './pick-place-gate';
import { pickPlaceGate } from './pick-place-gate';

function setupTest() {
  return {
    site: { kind: 'site', domain: 'example.org', subdomains: false } as const,
    entries: [
      { placeID: 'blocked', level: 'blocked' },
      { placeID: 'none', level: 'none' },
      { placeID: 'known', level: 'known' },
      { placeID: 'read', level: 'read' },
      { placeID: 'act', level: 'act' },
      { placeID: 'self', level: 'self' },
    ] as const,
  };
}

test.each([
  { level: 'blocked', gate: 'open' },
  { level: 'known', gate: 'passkey' },
  { level: 'read', gate: 'passkey' },
  { level: 'act', gate: 'passkey' },
] as const)('#pickPlaceGate gives an add at $level the gate $gate', (row) => {
  const ctx = setupTest();
  const write: PlaceWrite = { kind: 'add', key: ctx.site, level: row.level };

  expect(pickPlaceGate(ctx.entries, write)).toStrictEqual({ status: row.gate });
});

test.each([
  { from: 'blocked', to: 'known', gate: 'passkey' },
  { from: 'blocked', to: 'act', gate: 'passkey' },
  { from: 'none', to: 'known', gate: 'passkey' },
  { from: 'known', to: 'read', gate: 'passkey' },
  { from: 'read', to: 'act', gate: 'passkey' },
  { from: 'act', to: 'read', gate: 'open' },
  { from: 'act', to: 'known', gate: 'open' },
  { from: 'act', to: 'blocked', gate: 'open' },
  { from: 'known', to: 'blocked', gate: 'open' },
  { from: 'read', to: 'read', gate: 'open' },
] as const)('#pickPlaceGate gives a change from $from to $to the gate $gate', (row) => {
  const ctx = setupTest();
  const write: PlaceWrite = { kind: 'change', placeID: row.from, level: row.to };

  expect(pickPlaceGate(ctx.entries, write)).toStrictEqual({ status: row.gate });
});

test('#pickPlaceGate leaves a change of the name alone', () => {
  const ctx = setupTest();
  const write: PlaceWrite = { kind: 'change', placeID: 'act', level: undefined };

  expect(pickPlaceGate(ctx.entries, write)).toStrictEqual({ status: 'open' });
});

test.each([
  { placeID: 'known', gate: { status: 'open' } },
  { placeID: 'act', gate: { status: 'open' } },
  { placeID: 'blocked', gate: { status: 'passkey' } },
  { placeID: 'self', gate: { status: 'refused', reason: 'self_entry' } },
  { placeID: 'missing', gate: { status: 'refused', reason: 'not_found' } },
] as const)('#pickPlaceGate gives the removal of $placeID the gate $gate', (row) => {
  const ctx = setupTest();

  expect(pickPlaceGate(ctx.entries, { kind: 'remove', placeID: row.placeID })).toStrictEqual(
    row.gate,
  );
});

test('#pickPlaceGate refuses any change of one of your own places', () => {
  const ctx = setupTest();

  expect(
    pickPlaceGate(ctx.entries, { kind: 'change', placeID: 'self', level: 'known' }),
  ).toStrictEqual({ status: 'refused', reason: 'self_entry' });
});
