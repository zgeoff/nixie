import { expect, test } from 'bun:test';
import { findValueShape } from './find-value-shape.ts';

test('it finds the noun and the parts of a secret’s own sites before those of its feature', () => {
  const shape = findValueShape(
    {
      kind: 'own',
      sites: {
        approvedByAction: true,
        placement: { kind: 'typed', noun: 'gate pass', parts: { serial: { hide: 'as-text' } } },
      },
    },
    {
      sites: {
        approvedByAction: true,
        placement: { kind: 'typed', parts: { pin: { hide: 'never' } } },
      },
    },
  );

  expect<unknown>(shape).toStrictEqual({
    kind: 'typed',
    noun: 'gate pass',
    parts: { serial: { hide: 'as-text' } },
  });
});

test('it finds the parts of its feature’s sites for a secret with none of its own', () => {
  const shape = findValueShape(undefined, {
    sites: {
      approvedByAction: true,
      placement: { kind: 'typed', parts: { pin: { hide: 'as-lone-digits' } } },
    },
  });

  expect(shape?.parts).toStrictEqual({ pin: { hide: 'as-lone-digits' } });
});

test('it finds no parts for a password', () => {
  const shape = findValueShape(undefined, {
    sites: { origins: ['https://shop.test'], methods: [], placement: { kind: 'typed' } },
  });

  expect(shape?.parts).toBe(undefined);
});

test('it finds nothing for a secret that no page takes', () => {
  const shape = findValueShape(undefined, {
    sites: {
      origins: ['https://shop.test'],
      methods: ['GET'],
      placement: { kind: 'header', header: 'x-key' },
    },
  });

  expect(shape).toBe(undefined);
});

test('it finds parts with no names for a secret whose sites are lost', () => {
  const shape = findValueShape(
    { kind: 'lost' },
    { sites: { origins: ['https://shop.test'], methods: [], placement: { kind: 'typed' } } },
  );

  expect(shape).toStrictEqual({ parts: {} });
});
