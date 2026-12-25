import type { V1PlaceRow } from '../types.ts';

// A row of v1's directory: a site you marked known, unless the overrides say otherwise.
export function buildMockV1PlaceRow(overrides: Partial<V1PlaceRow> = {}): V1PlaceRow {
  return {
    placeID: 'p-1',
    shortID: 'aa1',
    origin: 'added',
    kind: 'site',
    trust: 'known',
    addedBy: 'you',
    name: null,
    domain: 'shop.example',
    hasSubdomains: false,
    addedSequence: 6,
    nameSequence: null,
    isRemoved: false,
    ...overrides,
  };
}
