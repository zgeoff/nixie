import { expect, test } from 'bun:test';
import { getApplied } from './get-applied.ts';

test('it returns the item and change of an applied result', () => {
  const item = {
    item: { type: 'garden.bed', id: 'bed-1' },
    shortID: 'b0001',
    version: 1,
    firstVersion: 1,
    state: 'active',
    flags: [],
    atMs: 0,
    actorID: 'actor-gardener',
    eventID: 'event-1',
    body: { name: 'herbs' },
  } as const;

  expect(getApplied({ kind: 'applied', item, changeID: 'event-1' })).toStrictEqual({
    item,
    changeID: 'event-1',
  });
});

test('it throws for a result that did not apply, naming its kind', () => {
  expect(() => getApplied({ kind: 'stale', current: 2 })).toThrowWithMessage(Error, /stale/u);
});
