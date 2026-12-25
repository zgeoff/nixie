import { expect, test } from 'bun:test';
import { pickHeldPlaces } from './pick-held-places.ts';

test.each([
  ['a site', ['Shop.example'], [{ kind: 'host', in: ['shop.example'] }]],
  [
    'a site with its www., once',
    ['www.shop.example', 'shop.example'],
    [{ kind: 'host', in: ['shop.example'] }],
  ],
  [
    'a site as a URL with a port',
    ['https://shop.example:8443/cart'],
    [{ kind: 'host', in: ['shop.example'] }],
  ],
  [
    'a site in other letters',
    ['bücher.example'],
    [{ kind: 'host', in: ['xn--bcher-kva.example'] }],
  ],
  ['an address of a network', ['10.0.0.7'], [{ kind: 'host', in: ['10.0.0.7'] }]],
  [
    'every subdomain of a site, for a mail too',
    ['*.Shop.example'],
    [
      { kind: 'host', in: ['shop.example'] },
      { kind: 'address', in: ['*.shop.example'] },
    ],
  ],
] as const)('it picks %s', (_, destinations, places) => {
  expect(pickHeldPlaces(destinations)).toStrictEqual(places);
});

test.each([
  ['a keyword', ['shop.example', '@known']],
  ['a mail address', ['robin@shop.example']],
  ['a mail domain', ['*@shop.example']],
  ['a phone number', ['+61400000000']],
  ['a chat handle', ['signal:1234']],
  ['a wildcard inside', ['shop.*']],
  ['www. before a name with no dot', ['www.localhost']],
  ['no text', [7]],
  ['no entry', []],
  ['no list', 'shop.example'],
])('it picks nothing for a list with %s', (_, destinations) => {
  expect(pickHeldPlaces(destinations)).toBeNull();
});
