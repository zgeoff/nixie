import { expect, test } from 'bun:test';
import type { PlacesListInput } from './collect-places-list';
import { collectPlacesList } from './collect-places-list';
import type { StoredPlace } from './read-places';
import { toMark } from './read-places';
import { toPlaceRulePattern } from './to-place-rule-pattern';
import type { PlaceKey, StoredPlaceLevel } from './types';

interface FilterCase {
  readonly title: string;
  readonly input: PlacesListInput;
  readonly shown: string[];
}

function setupTest() {
  const builder = {
    build: (
      shortID: string,
      key: PlaceKey,
      level: StoredPlaceLevel,
      extra: Partial<StoredPlace> = {},
    ): StoredPlace => ({
      placeID: `id-${shortID}`,
      shortID,
      key,
      mark: toMark(level),
      storedLevel: level,
      name: null,
      addedBy: 'you',
      isRemoved: false,
      addedSequence: Number(shortID.slice(1)),
      ...extra,
    }),
  };

  const build = builder.build;

  const places = [
    build('p1', { kind: 'site', domain: 'library.example.org', subdomains: true }, 'known', {
      name: 'The library',
    }),
    build('p2', { kind: 'site', domain: 'tickets.example.com', subdomains: false }, 'act'),
    build('p3', { kind: 'address', address: 'sam@example.org' }, 'known'),
    build('p4', { kind: 'site', domain: 'old.example.com', subdomains: false }, 'known', {
      isRemoved: true,
    }),
    build('p5', { kind: 'site', domain: 'news.example.net', subdomains: false }, 'blocked'),
  ];

  return {
    build,
    places,
    blocked: places
      .filter((place) => place.storedLevel === 'blocked')
      .map((place) => toPlaceRulePattern(place.key)),
  };
}

test('#collectPlacesList lists each live place with its short ID, in the order added', () => {
  const ctx = setupTest();

  expect(collectPlacesList(ctx.places, {}, ctx.blocked)).toStrictEqual({
    status: 'ok',
    total: 4,
    nextAfter: null,
    places: [
      { place: 'p1', key: '*.library.example.org', trust: 'known', name: 'The library' },
      { place: 'p2', key: 'tickets.example.com', trust: 'known', name: null },
      { place: 'p3', key: 'sam@example.org', trust: 'known', name: null },
      { place: 'p5', key: 'news.example.net', trust: 'blocked', name: null },
    ],
  });
});

test.each<FilterCase>([
  { title: 'trust', input: { trust: 'blocked' }, shown: ['p5'] },
  {
    title: 'trust known, a stored read or act level included',
    input: { trust: 'known' },
    shown: ['p1', 'p2', 'p3'],
  },
  { title: 'kind', input: { kind: 'address' }, shown: ['p3'] },
  { title: 'query on the name, in any case', input: { query: 'LIBRARY' }, shown: ['p1'] },
  { title: 'query on the key', input: { query: 'tickets' }, shown: ['p2'] },
  {
    title: 'trust and kind together',
    input: { trust: 'known', kind: 'site' },
    shown: ['p1', 'p2'],
  },
])('#collectPlacesList filters by $title', (row) => {
  const ctx = setupTest();
  const list = collectPlacesList(ctx.places, row.input, ctx.blocked);
  const shown = list.status === 'ok' ? list.places.map((entry) => entry.place) : null;

  expect(shown).toStrictEqual(row.shown);
});

test('#collectPlacesList returns only the entry that covers the place', () => {
  const ctx = setupTest();
  const list = collectPlacesList(ctx.places, { place: 'catalog.library.example.org' }, ctx.blocked);

  expect(list).toMatchObject({ status: 'ok', total: 1, places: [{ place: 'p1' }] });
});

test('#collectPlacesList returns none for a place that no entry covers', () => {
  const ctx = setupTest();

  expect(
    collectPlacesList(ctx.places, { place: 'unknown.example.net' }, ctx.blocked),
  ).toStrictEqual({
    status: 'ok',
    total: 0,
    nextAfter: null,
    places: [],
  });
});

test('#collectPlacesList counts every match in total and pages with after', () => {
  const ctx = setupTest();
  const first = collectPlacesList(ctx.places, { limit: 3 }, ctx.blocked);
  const second = collectPlacesList(ctx.places, { limit: 3, after: 'p3' }, ctx.blocked);

  expect({
    first: first.status === 'ok' ? [first.total, first.nextAfter] : null,
    second: second.status === 'ok' ? [second.total, second.nextAfter, second.places.length] : null,
  }).toStrictEqual({ first: [4, 'p3'], second: [4, null, 1] });
});

test('#collectPlacesList adds who added a place on request', () => {
  const ctx = setupTest();

  const list = collectPlacesList(
    [ctx.build('p1', { kind: 'phone', e164: '+61420000000' }, 'known', { addedBy: 'card' })],
    { detail: true },
    [],
  );

  expect(list).toMatchObject({ places: [{ addedBy: 'card' }] });
});

test('#collectPlacesList reports an after that no match holds', () => {
  const ctx = setupTest();

  expect(collectPlacesList(ctx.places, { after: 'zz' }, ctx.blocked)).toStrictEqual({
    status: 'unknown_after',
  });
});
