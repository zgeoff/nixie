import { expect, test } from 'bun:test';
import type { MatchFields, RuledPlace } from '../types.ts';
import { isPlacesMatch } from './is-places-match.ts';

type Listed = NonNullable<NonNullable<MatchFields['impact']>['destinations']>;

interface PlacesRow {
  readonly title: string;
  readonly listed: Listed;
  readonly destinations?: readonly RuledPlace[];
  readonly contacts: readonly RuledPlace[] | 'any';
  readonly covers: boolean;
  readonly catches: boolean;
}

test.each<PlacesRow>([
  {
    title: 'none, for an action with no place',
    listed: 'none',
    contacts: [],
    covers: true,
    catches: true,
  },
  {
    title: 'none, for an action with a contact',
    listed: 'none',
    contacts: [{ kind: 'host', id: 'shop.example' }],
    covers: false,
    catches: false,
  },
  {
    title: 'none, for an action that can contact any site',
    listed: 'none',
    contacts: 'any',
    covers: false,
    catches: false,
  },
  {
    title: 'the shop whose payment frame is all the action names',
    listed: [{ kind: 'host', in: ['shop.example'] }],
    destinations: [{ kind: 'payment-frame', id: 'https://pay.example' }],
    contacts: [{ kind: 'host', id: 'shop.example' }],
    covers: true,
    catches: true,
  },
  {
    title: 'people alone, for a payment frame and a shop',
    listed: [{ kind: 'address' }],
    destinations: [{ kind: 'payment-frame', id: 'https://pay.example' }],
    contacts: [{ kind: 'host', id: 'shop.example' }],
    covers: false,
    catches: false,
  },
  {
    title: 'a host, for a place that calls itself an origin and is none',
    listed: [{ kind: 'host', in: ['dock'] }],
    destinations: [{ kind: 'origin', id: 'dock' }],
    contacts: [],
    covers: false,
    catches: false,
  },
  {
    title: 'an origin that the rule and the action write alike, in another form',
    listed: [{ kind: 'origin', in: ['https://Shop.example:443'] }],
    destinations: [{ kind: 'origin', id: 'https://Shop.example:443' }],
    contacts: [],
    covers: true,
    catches: true,
  },
  {
    title: 'the range of a contact, written with an address inside it',
    listed: [{ kind: 'origin', in: ['http://nas.example'], within: 'fd00::1234/64' }],
    destinations: [{ kind: 'host', id: 'nas.example' }],
    contacts: [{ kind: 'origin', id: 'http://nas.example', within: 'fd00::/64' }],
    covers: true,
    catches: true,
  },
  {
    title: 'the site it reaches',
    listed: [{ kind: 'host', in: ['Shop.example'] }],
    destinations: [{ kind: 'host', id: 'shop.example' }],
    contacts: [{ kind: 'host', id: 'shop.example' }],
    covers: true,
    catches: true,
  },
  {
    title: 'the site above it',
    listed: [{ kind: 'host', in: ['shop.example'] }],
    destinations: [{ kind: 'host', id: 'www.shop.example' }],
    contacts: [{ kind: 'host', id: 'www.shop.example' }],
    covers: false,
    catches: true,
  },
  {
    title: 'the subdomains of the site above it',
    listed: [{ kind: 'host', in: ['*.shop.example'] }],
    destinations: [{ kind: 'host', id: 'www.shop.example' }],
    contacts: [{ kind: 'host', id: 'www.shop.example' }],
    covers: true,
    catches: true,
  },
  {
    title: 'a site whose name only ends the same',
    listed: [{ kind: 'host', in: ['shop.example'] }],
    destinations: [{ kind: 'host', id: 'myshop.example' }],
    contacts: [{ kind: 'host', id: 'myshop.example' }],
    covers: false,
    catches: false,
  },
  {
    title: 'the host of a contact on another port',
    listed: [{ kind: 'host', in: ['shop.example'] }],
    destinations: [{ kind: 'host', id: 'shop.example' }],
    contacts: [{ kind: 'origin', id: 'https://shop.example:8443' }],
    covers: false,
    catches: true,
  },
  {
    title: 'the host of a contact in a range',
    listed: [{ kind: 'host', in: ['shop.example'] }],
    destinations: [{ kind: 'host', id: 'shop.example' }],
    contacts: [{ kind: 'origin', id: 'https://shop.example', within: '192.168.1.0/24' }],
    covers: false,
    catches: true,
  },
  {
    title: 'the person alone, for an action with a contact',
    listed: [{ kind: 'address', in: ['robin@post.example'] }],
    destinations: [{ kind: 'address', id: 'robin@post.example' }],
    contacts: [{ kind: 'host', id: 'shop.example' }],
    covers: true,
    catches: true,
  },
  {
    title: 'the person and another site',
    listed: [{ kind: 'address' }, { kind: 'host', in: ['api.post.example'] }],
    destinations: [{ kind: 'address', id: 'robin@post.example' }],
    contacts: [{ kind: 'host', id: 'shop.example' }],
    covers: false,
    catches: true,
  },
  {
    title: 'the contact alone',
    listed: [{ kind: 'host', in: ['shop.example'] }],
    destinations: [{ kind: 'address', id: 'robin@post.example' }],
    contacts: [{ kind: 'host', id: 'shop.example' }],
    covers: false,
    catches: true,
  },
  {
    title: 'the origin and range it contacts',
    listed: [{ kind: 'origin', in: ['http://192.168.1.20:11434'], within: '192.168.1.20/32' }],
    destinations: [{ kind: 'host', id: '192.168.1.20' }],
    contacts: [{ kind: 'origin', id: 'http://192.168.1.20:11434', within: '192.168.1.20/32' }],
    covers: true,
    catches: true,
  },
  {
    title: 'the origin it contacts, with another range',
    listed: [{ kind: 'origin', in: ['http://192.168.1.20:11434'], within: '192.168.1.0/24' }],
    destinations: [{ kind: 'host', id: '192.168.1.20' }],
    contacts: [{ kind: 'origin', id: 'http://192.168.1.20:11434', within: '192.168.1.20/32' }],
    covers: false,
    catches: false,
  },
  {
    title: 'the origin it contacts, with no range',
    listed: [{ kind: 'origin', in: ['http://192.168.1.20:11434'] }],
    destinations: [{ kind: 'host', id: '192.168.1.20' }],
    contacts: [{ kind: 'origin', id: 'http://192.168.1.20:11434', within: '192.168.1.20/32' }],
    covers: false,
    catches: true,
  },
  {
    title: 'one of the two ways it reaches a site',
    listed: [{ kind: 'origin', in: ['https://shop.example:8443'] }],
    destinations: [{ kind: 'host', id: 'shop.example' }],
    contacts: [
      { kind: 'host', id: 'shop.example' },
      { kind: 'origin', id: 'https://shop.example:8443' },
    ],
    covers: false,
    catches: true,
  },
  {
    title: 'the origin of a plain site',
    listed: [{ kind: 'origin', in: ['https://shop.example'] }],
    destinations: [{ kind: 'host', id: 'shop.example' }],
    contacts: [{ kind: 'host', id: 'shop.example' }],
    covers: true,
    catches: true,
  },
  {
    title: 'a site, for an action that can contact any',
    listed: [{ kind: 'host', in: ['shop.example'] }],
    contacts: 'any',
    covers: false,
    catches: false,
  },
  {
    title: 'every site, for an action that can contact any',
    listed: [{ kind: 'host' }],
    contacts: 'any',
    covers: false,
    catches: true,
  },
  {
    title: 'every person, for an action that reaches nobody and can contact any site',
    listed: [{ kind: 'address' }],
    contacts: 'any',
    covers: false,
    catches: false,
  },
  {
    title: 'the person, for an action that can contact any site',
    listed: [{ kind: 'address' }],
    destinations: [{ kind: 'address', id: 'robin@post.example' }],
    contacts: 'any',
    covers: true,
    catches: true,
  },
  {
    title: 'every site, for a contact on another port',
    listed: [{ kind: 'host' }],
    destinations: [{ kind: 'host', id: 'shop.example' }],
    contacts: [{ kind: 'origin', id: 'https://shop.example:8443' }],
    covers: false,
    catches: true,
  },
  {
    title: 'a list that holds the host of a contact on another port',
    listed: [{ kind: 'host', in: ['@blocked'] }],
    destinations: [{ kind: 'address', id: 'robin@post.example' }],
    contacts: [
      {
        kind: 'origin',
        id: 'https://shop.example:8443',
        lists: [],
        hostLists: [{ name: '@blocked', sinceMs: 0 }],
      },
    ],
    covers: false,
    catches: true,
  },
  {
    title: 'the origin of a site that it contacts on another port alone',
    listed: [{ kind: 'origin', in: ['https://shop.example'] }],
    destinations: [{ kind: 'host', id: 'shop.example' }],
    contacts: [{ kind: 'origin', id: 'https://shop.example:8443' }],
    covers: false,
    catches: false,
  },
  {
    title: 'the origin of a site that it reaches with no contact of its own',
    listed: [{ kind: 'origin', in: ['https://shop.example'] }],
    destinations: [{ kind: 'host', id: 'shop.example' }],
    contacts: [],
    covers: true,
    catches: true,
  },
  {
    title: 'its origin and its IPv6 range, each written in another way',
    listed: [{ kind: 'origin', in: ['http://Lamp.example:80'], within: 'FD00::/64' }],
    destinations: [{ kind: 'host', id: 'lamp.example' }],
    contacts: [{ kind: 'origin', id: 'http://lamp.example', within: 'fd00::/64' }],
    covers: true,
    catches: true,
  },
  {
    title: 'a shop, for a checkout that shows a payment frame',
    listed: [{ kind: 'host', in: ['shop.example'] }],
    destinations: [
      { kind: 'host', id: 'shop.example' },
      { kind: 'payment-frame', id: 'https://pay.example' },
    ],
    contacts: [],
    covers: true,
    catches: true,
  },
  {
    title: 'a payment frame, for a checkout that shows it',
    listed: [{ kind: 'payment-frame', in: ['https://pay.example'] }],
    destinations: [
      { kind: 'host', id: 'shop.example' },
      { kind: 'payment-frame', id: 'https://pay.example' },
    ],
    contacts: [],
    covers: false,
    catches: true,
  },
  {
    title: 'a shop, for an action that names a payment frame alone',
    listed: [{ kind: 'host', in: ['shop.example'] }],
    destinations: [{ kind: 'payment-frame', id: 'https://pay.example' }],
    contacts: [],
    covers: false,
    catches: false,
  },
])('it reads a list that names $title', (row) => {
  const held = { destinations: row.destinations ?? [], contacts: row.contacts };

  expect({
    covers: isPlacesMatch(row.listed, held, true),
    catches: isPlacesMatch(row.listed, held, false),
  }).toStrictEqual({ covers: row.covers, catches: row.catches });
});
