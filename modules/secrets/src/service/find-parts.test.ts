import { expect, test } from 'bun:test';
import { findParts } from './find-parts.ts';

test('it finds the parts of a secret’s own sites before those of its feature', () => {
  const parts = findParts(
    {
      kind: 'own',
      sites: {
        approvedByAction: true,
        placement: { kind: 'typed', parts: { serial: { hide: 'as-text' } } },
      },
    },
    { approvedByAction: true, placement: { kind: 'typed', parts: { pin: { hide: 'never' } } } },
  );

  expect(parts).toStrictEqual({ serial: { hide: 'as-text' } });
});

test('it finds the parts of its feature’s sites for a secret with none of its own', () => {
  const parts = findParts(undefined, {
    approvedByAction: true,
    placement: { kind: 'typed', parts: { pin: { hide: 'as-lone-digits' } } },
  });

  expect(parts).toStrictEqual({ pin: { hide: 'as-lone-digits' } });
});

test('it finds none for a password', () => {
  const parts = findParts(undefined, {
    origins: ['https://shop.test'],
    methods: [],
    placement: { kind: 'typed' },
  });

  expect(parts).toBe(undefined);
});

test('it finds parts with no names for a secret whose sites are lost', () => {
  const parts = findParts(
    { kind: 'lost' },
    { origins: ['https://shop.test'], methods: [], placement: { kind: 'typed' } },
  );

  expect(parts).toStrictEqual({});
});
