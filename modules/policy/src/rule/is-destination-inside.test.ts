import { expect, test } from 'bun:test';
import { isDestinationInside } from './is-destination-inside';

function setupTest() {
  return {
    kinds: {
      allow: { id: 'allow-sends', isAllow: true },
      deny: { id: 'block-evil', isAllow: false },
      place: { id: 'place-blocked', isAllow: false },
    },
  };
}

test.each([
  {
    title: 'an exact address inside a domain pattern',
    inner: 'pat@example.com',
    outer: '*@example.com',
    kind: 'allow',
    isInside: true,
  },
  {
    title: 'a domain pattern inside an exact address',
    inner: '*@example.com',
    outer: 'pat@example.com',
    kind: 'allow',
    isInside: false,
  },
  {
    title: 'a keyword inside the same keyword',
    inner: '@known',
    outer: '@known',
    kind: 'allow',
    isInside: true,
  },
  {
    title: 'a keyword inside another keyword',
    inner: '@self',
    outer: '@known',
    kind: 'allow',
    isInside: false,
  },
  {
    title: 'a keyword inside a bare wildcard',
    inner: '@known',
    outer: '*',
    kind: 'allow',
    isInside: true,
  },
  {
    title: 'a pattern inside a keyword',
    inner: 'sam@example.com',
    outer: '@known',
    kind: 'allow',
    isInside: false,
  },
  {
    title: 'a deny address inside the deny domain',
    inner: 'pat@example.com',
    outer: '*@example.com',
    kind: 'deny',
    isInside: true,
  },
  {
    title: 'a deny site inside a wildcard on a public suffix',
    inner: 'evil.com',
    outer: '*.com',
    kind: 'deny',
    isInside: false,
  },
  {
    title: 'a deny site inside a place that covers it',
    inner: 'evil.example',
    outer: '*.evil.example',
    kind: 'deny',
    isInside: true,
  },
  {
    title: 'a place inside a place that covers it',
    inner: 'private.example.org',
    outer: '*.example.org',
    kind: 'place',
    isInside: true,
  },
  {
    title: 'a place outside every place',
    inner: 'example.net',
    outer: '*.example.org',
    kind: 'place',
    isInside: false,
  },
] as const)('#isDestinationInside holds for $title: $isInside', (row) => {
  const ctx = setupTest();

  expect(isDestinationInside(row.inner, row.outer, ctx.kinds[row.kind])).toBe(row.isInside);
});

test.each([
  ['@self', '@owner', true],
  ['@owner', '@self', true],
  ['@assistant', '@self', false],
  ['@owner', '@assistant', false],
] as const)('it compares %s to %s by role', (inner, outer, expected) => {
  expect(isDestinationInside(inner, outer, { id: 'mail', isAllow: true })).toBe(expected);
});
