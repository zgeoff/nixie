import { expect, test } from 'bun:test';
import { buildMockV1PlaceRow } from './build-mock-v1-place-row.ts';

test('it builds a known site, with the overrides in place of its own values', () => {
  expect(buildMockV1PlaceRow({ trust: 'self' })).toStrictEqual({
    placeID: 'p-1',
    shortID: 'aa1',
    origin: 'added',
    kind: 'site',
    trust: 'self',
    addedBy: 'you',
    name: null,
    domain: 'shop.example',
    hasSubdomains: false,
    addedSequence: 6,
    nameSequence: null,
    isRemoved: false,
  });
});
