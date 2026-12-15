import { expect, test } from 'bun:test';
import type { ListedPlace } from './sort-places';
import { sortPlaces } from './sort-places';

test('it sorts your own places first, then the known ones, then the rest, each by key', () => {
  const base: ListedPlace = {
    placeID: 'p',
    shortID: 's',
    kind: 'site',
    key: 'a.example.org',
    subdomains: false,
    trust: 'known',
    name: null,
    addedBy: 'you',
  };

  const sorted = sortPlaces([
    { ...base, key: 'z.example.org', trust: 'none' },
    { ...base, key: 'b.example.org', trust: 'blocked' },
    { ...base, key: 'm.example.org', trust: 'known' },
    { ...base, key: 'a.example.org', trust: 'known' },
    { ...base, key: 'me@example.org', kind: 'address', trust: 'self' },
  ]);

  expect(sorted.map((place) => place.key)).toStrictEqual([
    'me@example.org',
    'a.example.org',
    'm.example.org',
    'z.example.org',
    'b.example.org',
  ]);
});
