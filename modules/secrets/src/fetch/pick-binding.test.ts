import { expect, test } from 'bun:test';
import type { Sites } from '../types.ts';
import { pickBinding } from './pick-binding.ts';

test.each([
  { name: 'a path the sites leave out', url: 'https://seeds.test/other', headers: {} },
  { name: 'a host the sites leave out', url: 'https://bulbs.test/v1', headers: {} },
])('it names the sites as the cause for $name', (row) => {
  const sites: Sites = {
    origins: ['https://seeds.test'],
    paths: ['/v1'],
    methods: ['GET'],
    placement: { kind: 'query', name: 'key' },
  };

  const picked = pickBinding(sites, {
    url: new URL(row.url),
    method: 'GET',
    headers: new Headers(row.headers),
  });

  expect(picked).toStrictEqual({
    kind: 'refused',
    why: expect.any(String),
    code: 'OUTSIDE_SITES',
  });
});

test.each([
  { name: 'a user name in the URL', url: 'https://gardener@seeds.test/other', headers: {} },
  {
    name: 'a header only nixie sets',
    url: 'https://seeds.test/other',
    headers: { authorization: 'mine' },
  },
  {
    name: 'a query parameter only nixie sets',
    url: 'https://seeds.test/other?key=mine',
    headers: {},
  },
])('it names no code for an outside request with $name', (row) => {
  const sites: Sites = {
    origins: ['https://seeds.test'],
    paths: ['/v1'],
    methods: ['GET'],
    placement: { kind: 'query', name: 'key' },
  };

  const picked = pickBinding(sites, {
    url: new URL(row.url),
    method: 'GET',
    headers: new Headers(row.headers),
  });

  expect(picked).toStrictEqual({ kind: 'refused', why: expect.any(String) });
});
