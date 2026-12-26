import { expect, test } from 'bun:test';
import type { Placement } from '../types.ts';
import { buildPlacedRequest } from './build-placed-request.ts';

test.each<[string, Placement, Record<string, string>, Record<string, string>]>([
  ['a header', { kind: 'header', header: 'x-seed-key' }, {}, { 'x-seed-key': 'sow-deep-7' }],
  [
    'a bearer header',
    { kind: 'header', header: 'authorization', scheme: 'bearer' },
    {},
    { authorization: 'Bearer sow-deep-7' },
  ],
  [
    'a stand-in header, replaced whole',
    { kind: 'stand-in', header: 'authorization', standIn: 'STAND-IN', scheme: 'bearer' },
    { authorization: 'Bearer prefix-STAND-IN' },
    { authorization: 'Bearer sow-deep-7' },
  ],
  [
    'a plain stand-in header',
    { kind: 'stand-in', header: 'x-seed-key', standIn: 'STAND-IN' },
    { 'x-seed-key': 'STAND-IN' },
    { 'x-seed-key': 'sow-deep-7' },
  ],
])('it places the secret in %s', (_name, placement, sent, expected) => {
  const placed = buildPlacedRequest(placement, 'sow-deep-7', {
    url: new URL('https://seeds.test/v1/packets'),
    method: 'GET',
    headers: new Headers(sent),
  });

  expect({ url: placed.url.href, headers: Object.fromEntries(placed.headers) }).toStrictEqual({
    url: 'https://seeds.test/v1/packets',
    headers: expected,
  });
});

test('it places the secret in a query parameter, encoded', () => {
  const placed = buildPlacedRequest({ kind: 'query', name: 'key' }, 'sow deep&7', {
    url: new URL('https://seeds.test/v1/packets?bed=3'),
    method: 'GET',
    headers: new Headers(),
  });

  expect(placed.url.href).toBe('https://seeds.test/v1/packets?bed=3&key=sow+deep%267');
});
