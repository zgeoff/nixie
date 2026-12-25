import { expect, test } from 'bun:test';
import { sortPlaces } from './sort-places.ts';
import { buildMockListedPlace } from './test-utils/build-mock-listed-place.ts';

test('it puts your own places first, then the known ones, then the blocked ones, each in the order they came', () => {
  const sorted = sortPlaces([
    buildMockListedPlace({ place: 'ads.example', level: 'blocked' }),
    buildMockListedPlace({ place: 'seeds.example', level: 'known' }),
    buildMockListedPlace({ place: 'robin@home.example', level: 'yours' }),
    buildMockListedPlace({ place: 'pots.example', level: 'known' }),
  ]);

  expect(sorted.map((place) => place.place)).toStrictEqual([
    'robin@home.example',
    'seeds.example',
    'pots.example',
    'ads.example',
  ]);
});
