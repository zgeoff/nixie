import { expect, test } from 'bun:test';
import { collectPlaceMismatches } from './collect-place-mismatches.ts';
import type { StagedPlaceEvent } from './collect-place-mismatches.ts';
import type { PlannedPlace } from './types.ts';

function setupTest() {
  const target = {
    actors: { ownerID: 'owner-1', assistantID: 'assistant-1', systemID: 'system-1' },
    eventIDOf: (sequence: number) => `history-${String(sequence)}`,
    fingerprint: (feature: string, text: string) => `${feature}/${String(text.length)}`,
  };

  const place: PlannedPlace = {
    text: 'sam@shop.example',
    kind: 'address',
    level: 'blocked',
    name: 'Sam',
    addedBy: 'proposal',
    atMs: 6000,
    entry: { placeID: 'p-1', shortID: 'aa1' },
    sequences: [6],
  };

  const event: StagedPlaceEvent = {
    kind: 'places.added',
    atMs: 6000,
    actorID: 'assistant-1',
    subject: { type: 'places.place', id: 'p-1' },
    shortID: 'aa1',
    references: [{ role: 'copied-from', target: { type: 'event', id: 'history-6' } }],
    clear: { kind: 'address', level: 'blocked', key: 'places/16', addedBy: 'proposal' },
    payload: { place: 'sam@shop.example', name: 'Sam' },
  };

  return { target, place, event };
}

test('it finds no mismatch in the event that the import writes', () => {
  const ctx = setupTest();

  expect(collectPlaceMismatches([ctx.place], [ctx.event], ctx.target)).toStrictEqual([]);
});

test('it takes the IDs that the import gave a block with no entry in v1', () => {
  const ctx = setupTest();

  expect(
    collectPlaceMismatches([{ ...ctx.place, entry: null }], [ctx.event], ctx.target),
  ).toStrictEqual([]);
});

test('it names a field that differs, and no word of the place', () => {
  const ctx = setupTest();
  const event = { ...ctx.event, clear: { ...ctx.event.clear, level: 'known' }, payload: null };

  expect(collectPlaceMismatches([ctx.place], [event], ctx.target)).toStrictEqual([
    { what: 'place aa1', detail: 'its staged event differs from v1 in clear, payload' },
  ]);
});

test('it finds a place that is missing', () => {
  const ctx = setupTest();

  expect(collectPlaceMismatches([ctx.place], [], ctx.target)).toStrictEqual([
    { what: 'place aa1', detail: 'has 0 staged events, expected 1' },
  ]);
});

test('it finds an event about a place that the plan has not', () => {
  const ctx = setupTest();

  expect(collectPlaceMismatches([], [ctx.event], ctx.target)).toStrictEqual([
    { what: 'places', detail: 'the staged log holds 1 events about places, expected 0' },
  ]);
});
