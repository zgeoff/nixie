import { expect, test } from 'bun:test';
import type { Binding, Sites } from '../types.ts';
import { isReleaseMatch } from './is-release-match.ts';

function setupTest() {
  const own: Binding = {
    origins: ['https://seeds.test', 'https://bulbs.test'],
    hostSuffixes: ['.api.seeds.test'],
    paths: ['/v1'],
    methods: ['POST'],
    placement: { kind: 'header', header: 'authorization', scheme: 'bearer' },
  };

  return { own };
}

test.each<{ name: string; change: Partial<Binding> }>([
  { name: 'the same sites', change: {} },
  { name: 'another path', change: { paths: ['/v2'] } },
  { name: 'no paths', change: { paths: [] } },
  { name: 'another method', change: { methods: ['GET', 'DELETE'] } },
  {
    name: 'the origins in another order',
    change: { origins: ['https://bulbs.test', 'https://seeds.test'] },
  },
])('it matches a release entry with $name', (row) => {
  const ctx = setupTest();

  expect(isReleaseMatch({ ...ctx.own, ...row.change }, ctx.own)).toBe(true);
});

test.each<{ name: string; change: Partial<Binding> }>([
  { name: 'another origin', change: { origins: ['https://seeds.test', 'https://trees.test'] } },
  { name: 'an origin less', change: { origins: ['https://seeds.test'] } },
  {
    name: 'an origin more',
    change: { origins: ['https://seeds.test', 'https://bulbs.test', 'https://trees.test'] },
  },
  { name: 'another suffix', change: { hostSuffixes: ['.files.seeds.test'] } },
  { name: 'no suffix', change: { hostSuffixes: [] } },
  { name: 'another header', change: { placement: { kind: 'header', header: 'x-seed-key' } } },
  { name: 'another kind of placement', change: { placement: { kind: 'query', name: 'key' } } },
])('it does not match a release entry with $name', (row) => {
  const ctx = setupTest();

  expect(isReleaseMatch({ ...ctx.own, ...row.change }, ctx.own)).toBe(false);
});

test.each<{ name: string; placement: Binding['placement']; isMatch: boolean }>([
  { name: 'header', placement: { kind: 'header', header: 'x-seed-key' }, isMatch: true },
  { name: 'query', placement: { kind: 'query', name: 'key' }, isMatch: true },
  { name: 'basic', placement: { kind: 'basic', user: 'gardener' }, isMatch: true },
  { name: 'typed', placement: { kind: 'typed' }, isMatch: false },
  { name: 'client', placement: { kind: 'client' }, isMatch: false },
  {
    name: 'stand-in',
    placement: { kind: 'stand-in', header: 'x-seed-key', standIn: 'STAND-IN' },
    isMatch: false,
  },
])('it answers $isMatch for the same sites with a $name placement', (row) => {
  const ctx = setupTest();
  const sites = { ...ctx.own, placement: row.placement };

  expect(isReleaseMatch(sites, sites)).toBe(row.isMatch);
});

test.each<{ name: string; release: Sites; own: Sites; isMatch: boolean }>([
  {
    name: 'a value that goes where the approved action says',
    release: {
      approvedByAction: true,
      placement: { kind: 'typed', parts: { pin: { hide: 'never' } } },
    },
    own: {
      approvedByAction: true,
      placement: { kind: 'typed', parts: { pin: { hide: 'never' } } },
    },
    isMatch: false,
  },
  {
    name: 'the same bindings in another order',
    release: [
      {
        origins: ['https://bulbs.test'],
        methods: ['GET'],
        placement: { kind: 'query', name: 'key' },
      },
      {
        origins: ['https://seeds.test'],
        methods: ['GET'],
        placement: { kind: 'header', header: 'x-seed-key' },
      },
    ],
    own: [
      {
        origins: ['https://seeds.test'],
        methods: ['POST'],
        placement: { kind: 'header', header: 'x-seed-key' },
      },
      {
        origins: ['https://bulbs.test'],
        methods: ['POST'],
        placement: { kind: 'query', name: 'key' },
      },
    ],
    isMatch: true,
  },
  {
    name: 'placements that swap origins',
    release: [
      {
        origins: ['https://seeds.test'],
        methods: ['GET'],
        placement: { kind: 'query', name: 'key' },
      },
      {
        origins: ['https://bulbs.test'],
        methods: ['GET'],
        placement: { kind: 'header', header: 'x-seed-key' },
      },
    ],
    own: [
      {
        origins: ['https://seeds.test'],
        methods: ['GET'],
        placement: { kind: 'header', header: 'x-seed-key' },
      },
      {
        origins: ['https://bulbs.test'],
        methods: ['GET'],
        placement: { kind: 'query', name: 'key' },
      },
    ],
    isMatch: false,
  },
  {
    name: 'two bindings for one host where one was',
    release: [
      {
        origins: ['https://seeds.test'],
        paths: ['/v1'],
        methods: ['GET'],
        placement: { kind: 'header', header: 'x-seed-key' },
      },
      {
        origins: ['https://seeds.test'],
        paths: ['/v2'],
        methods: ['GET'],
        placement: { kind: 'header', header: 'x-seed-key' },
      },
    ],
    own: {
      origins: ['https://seeds.test'],
      methods: ['GET'],
      placement: { kind: 'header', header: 'x-seed-key' },
    },
    isMatch: false,
  },
  {
    name: 'one partner for two bindings',
    release: [
      {
        origins: ['https://seeds.test'],
        methods: ['GET'],
        placement: { kind: 'header', header: 'x-seed-key' },
      },
      {
        origins: ['https://bulbs.test'],
        methods: ['GET'],
        placement: { kind: 'header', header: 'x-seed-key' },
      },
    ],
    own: [
      {
        origins: ['https://seeds.test'],
        paths: ['/v1'],
        methods: ['GET'],
        placement: { kind: 'header', header: 'x-seed-key' },
      },
      {
        origins: ['https://seeds.test'],
        paths: ['/v2'],
        methods: ['GET'],
        placement: { kind: 'header', header: 'x-seed-key' },
      },
    ],
    isMatch: false,
  },
  {
    name: 'two placements on one origin',
    release: [
      {
        origins: ['https://seeds.test'],
        paths: ['/b'],
        methods: ['GET'],
        placement: { kind: 'header', header: 'x-seed-key' },
      },
      {
        origins: ['https://seeds.test'],
        paths: ['/a'],
        methods: ['GET'],
        placement: { kind: 'query', name: 'key' },
      },
    ],
    own: [
      {
        origins: ['https://seeds.test'],
        paths: ['/a'],
        methods: ['GET'],
        placement: { kind: 'header', header: 'x-seed-key' },
      },
      {
        origins: ['https://seeds.test'],
        paths: ['/b'],
        methods: ['GET'],
        placement: { kind: 'query', name: 'key' },
      },
    ],
    isMatch: false,
  },
  {
    name: 'a suffix that covers an origin with another placement',
    release: [
      {
        origins: [],
        hostSuffixes: ['.seeds.test'],
        methods: ['GET'],
        placement: { kind: 'header', header: 'x-seed-key' },
      },
      {
        origins: ['https://files.seeds.test'],
        methods: ['GET'],
        placement: { kind: 'query', name: 'key' },
      },
    ],
    own: [
      {
        origins: [],
        hostSuffixes: ['.seeds.test'],
        methods: ['GET'],
        placement: { kind: 'header', header: 'x-seed-key' },
      },
      {
        origins: ['https://files.seeds.test'],
        methods: ['GET'],
        placement: { kind: 'query', name: 'key' },
      },
    ],
    isMatch: false,
  },
  {
    name: 'a suffix under another suffix with another placement',
    release: [
      {
        origins: [],
        hostSuffixes: ['.seeds.test'],
        methods: ['GET'],
        placement: { kind: 'header', header: 'x-seed-key' },
      },
      {
        origins: [],
        hostSuffixes: ['.files.seeds.test'],
        methods: ['GET'],
        placement: { kind: 'query', name: 'key' },
      },
    ],
    own: [
      {
        origins: [],
        hostSuffixes: ['.seeds.test'],
        methods: ['GET'],
        placement: { kind: 'header', header: 'x-seed-key' },
      },
      {
        origins: [],
        hostSuffixes: ['.files.seeds.test'],
        methods: ['GET'],
        placement: { kind: 'query', name: 'key' },
      },
    ],
    isMatch: false,
  },
])('it answers $isMatch for $name', (row) => {
  expect(isReleaseMatch(row.release, row.own)).toBe(row.isMatch);
});
