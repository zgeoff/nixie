import { expect, test } from 'bun:test';
import { sortPlaces } from './sort-places.ts';
import { buildMockListedPlace } from './test-utils/build-mock-listed-place.ts';

test('it puts your own places first, then the known ones, then the blocked ones, each by the place', () => {
  const sorted = sortPlaces([
    buildMockListedPlace({ place: 'weeds.example', level: 'blocked' }),
    buildMockListedPlace({ place: 'ads.example', level: 'blocked' }),
    buildMockListedPlace({ place: 'seeds.example', level: 'known', name: 'A shop' }),
    buildMockListedPlace({ place: 'robin@home.example', level: 'yours' }),
    buildMockListedPlace({ place: '+447700900123', level: 'yours' }),
    buildMockListedPlace({ place: 'pots.example', level: 'known' }),
  ]);

  expect(sorted.map((place) => place.place)).toStrictEqual([
    '+447700900123',
    'robin@home.example',
    'pots.example',
    'seeds.example',
    'ads.example',
    'weeds.example',
  ]);
});

test("it puts a place that nixie can't read last in its part", () => {
  const sorted = sortPlaces([
    buildMockListedPlace({ place: null }),
    buildMockListedPlace({ place: 'seeds.example' }),
    buildMockListedPlace({ place: 'ads.example', level: 'blocked' }),
  ]);

  expect(sorted.map((place) => place.place)).toStrictEqual(['seeds.example', null, 'ads.example']);
});
