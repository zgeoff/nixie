import { expect, test } from 'bun:test';
import { buildMockWireEvent } from './build-mock-wire-event.ts';

test('it builds an event that nothing erased', () => {
  expect(buildMockWireEvent()).toStrictEqual({
    seq: 1,
    atMs: 1_800_000_000_000,
    actorID: 'actor-owner',
    eventKind: 'garden.watered',
    subject: { type: 'garden.bed', id: 'bed-1' },
    shortID: null,
    references: [],
    clear: {},
    erased: false,
  });
});

test('it takes the fields a test sets over its defaults', () => {
  expect(buildMockWireEvent({ seq: 7, eventKind: 'garden.weeded' })).toMatchObject({
    seq: 7,
    eventKind: 'garden.weeded',
  });
});
