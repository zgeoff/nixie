import { expect, test } from 'bun:test';
import { buildMockListedPlace } from './build-mock-listed-place.ts';

test('it builds a known site, with what the test changes', () => {
  expect(buildMockListedPlace({ name: 'Seed shop' })).toStrictEqual({
    placeID: 'place-1',
    place: 'seeds.example',
    kind: 'site',
    level: 'known',
    name: 'Seed shop',
    addedBy: 'you',
    addedAtMs: 1_800_000_000_000,
  });
});
