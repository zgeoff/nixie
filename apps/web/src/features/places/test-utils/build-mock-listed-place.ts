import type { ListedPlace } from '../types.ts';

// A site you marked known, as places.list answers it.
export function buildMockListedPlace(overrides: Partial<ListedPlace> = {}): ListedPlace {
  return {
    placeID: 'place-1',
    place: 'seeds.example',
    kind: 'site',
    level: 'known',
    name: null,
    addedBy: 'you',
    addedAtMs: 1_800_000_000_000,
    ...overrides,
  };
}
