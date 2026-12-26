import { expect, test } from 'bun:test';
import { parseImpactPlaces } from './parse-impact-places.ts';

test('it takes https at each site an action reaches when it names no contacts', () => {
  const destinations = [
    { kind: 'host', id: 'shop.example' },
    { kind: 'address', id: 'robin@post.example' },
  ];

  expect(parseImpactPlaces({ destinations })).toStrictEqual({
    kind: 'parsed',
    destinations,
    contacts: [{ origin: 'https://shop.example', within: null }],
  });
});

test('it takes the hosts of the contacts as the destinations of an action that names none', () => {
  expect(
    parseImpactPlaces({
      destinations: [],
      contacts: [
        'https://api.post.example',
        'https://api.post.example:8443',
        { origin: 'http://192.168.1.20:11434', within: '192.168.1.20/32' },
      ],
    }),
  ).toStrictEqual({
    kind: 'parsed',
    destinations: [
      { kind: 'host', id: 'api.post.example' },
      { kind: 'host', id: '192.168.1.20' },
    ],
    contacts: [
      { origin: 'https://api.post.example', within: null },
      { origin: 'https://api.post.example:8443', within: null },
      { origin: 'http://192.168.1.20:11434', within: '192.168.1.20/32' },
    ],
  });
});

test('it keeps a contact written twice once', () => {
  expect(
    parseImpactPlaces({
      destinations: [],
      contacts: ['https://post.example', 'https://POST.example:443'],
    }),
  ).toStrictEqual({
    kind: 'parsed',
    destinations: [{ kind: 'host', id: 'post.example' }],
    contacts: [{ origin: 'https://post.example', within: null }],
  });
});

test('it adds no destination for an action that can contact any site', () => {
  expect(parseImpactPlaces({ destinations: [], contacts: 'any' })).toStrictEqual({
    kind: 'parsed',
    destinations: [],
    contacts: 'any',
  });
});

test.each([
  ['a contact', { destinations: [], contacts: ['https://post.example/send'] }],
  [
    'a site that no contact is written for',
    { destinations: [{ kind: 'host', id: 'post.example/a' }] },
  ],
])('it refuses %s with a path', (_name, named) => {
  expect(parseImpactPlaces(named)).toStrictEqual({ kind: 'invalid', reason: expect.any(String) });
});

test.each([
  ['no contacts', undefined],
  ['its own contacts', []],
  ['contacts that can be any site', 'any' as const],
])('it refuses a site in another form than its own beside %s', (_name, contacts) => {
  expect(
    parseImpactPlaces({
      destinations: [
        { kind: 'host', id: 'shop.example' },
        { kind: 'payment-frame', id: 'https://PAY.example' },
      ],
      ...(contacts === undefined ? {} : { contacts }),
    }),
  ).toStrictEqual({ kind: 'invalid', reason: expect.any(String) });
});
