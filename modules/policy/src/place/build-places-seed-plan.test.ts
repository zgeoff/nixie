import { expect, test } from 'bun:test';
import { buildPlacesSeedPlan } from './build-places-seed-plan';

test('it adds each place of the file that no entry holds, marked known', () => {
  const plan = buildPlacesSeedPlan(
    [
      {
        key: { kind: 'site', domain: 'library.example.org', subdomains: true },
        name: null,
      },
    ],
    [],
  );

  expect({
    adds: plan.adds.map((add) => [add.key.domain, add.mark]),
    removes: plan.removes,
  }).toStrictEqual({ adds: [['library.example.org', 'known']], removes: [] });
});

test('it removes an entry that it added and the file no longer lists', () => {
  const plan = buildPlacesSeedPlan(
    [],
    [
      {
        placeID: 'p1',
        key: { kind: 'site', domain: 'library.example.org', subdomains: false },
        mark: 'known',
        name: null,
        addedBy: 'seed',
        isChanged: false,
      },
    ],
  );

  expect(plan).toStrictEqual({ adds: [], removes: ['p1'] });
});

test('it leaves an entry that you added or changed where it is', () => {
  const key = { kind: 'site', domain: 'library.example.org', subdomains: false } as const;

  const plan = buildPlacesSeedPlan(
    [{ key, name: 'The library' }],
    [
      { placeID: 'yours', key, mark: 'known', name: null, addedBy: 'you', isChanged: false },
      {
        placeID: 'edited',
        key: { kind: 'site', domain: 'other.example.org', subdomains: false },
        mark: 'known',
        name: null,
        addedBy: 'seed',
        isChanged: true,
      },
    ],
  );

  expect(plan).toStrictEqual({ adds: [], removes: [] });
});

test('it replaces an entry that it added with no mark when the file lists it', () => {
  const key = { kind: 'mail_domain', domain: 'example.org', subdomains: false } as const;

  const plan = buildPlacesSeedPlan(
    [{ key, name: null }],
    [{ placeID: 'p1', key, mark: null, name: null, addedBy: 'seed', isChanged: false }],
  );

  expect({
    adds: plan.adds.map((add) => add.mark),
    removes: plan.removes,
  }).toStrictEqual({ adds: ['known'], removes: ['p1'] });
});

test('it replaces an entry that it added when the file changes only its name', () => {
  const key = { kind: 'site', domain: 'library.example.org', subdomains: false } as const;

  const plan = buildPlacesSeedPlan(
    [{ key, name: 'The town library' }],
    [{ placeID: 'p1', key, mark: 'known', name: 'The library', addedBy: 'seed', isChanged: false }],
  );

  expect({
    adds: plan.adds.map((add) => [add.mark, add.name]),
    removes: plan.removes,
  }).toStrictEqual({ adds: [['known', 'The town library']], removes: ['p1'] });
});

test('it leaves an entry alone when the file lists it as it is', () => {
  const key = { kind: 'site', domain: 'library.example.org', subdomains: false } as const;

  const plan = buildPlacesSeedPlan(
    [{ key, name: 'The library' }],
    [{ placeID: 'p1', key, mark: 'known', name: 'The library', addedBy: 'seed', isChanged: false }],
  );

  expect(plan).toStrictEqual({ adds: [], removes: [] });
});
