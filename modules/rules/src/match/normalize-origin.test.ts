import { expect, test } from 'bun:test';
import { normalizeOrigin } from './normalize-origin.ts';

test.each([
  ['https://Shop.example:443', undefined, 'https://shop.example', null],
  ['https://*.Shop.example:8443', undefined, 'https://*.shop.example:8443', null],
  ['https://*.shop.example:443', undefined, 'https://*.shop.example:443', null],
  ['wss://*.Shop.example', undefined, 'https://*.shop.example', null],
  ['ws://*.shop.example:8080', undefined, 'http://*.shop.example:8080', null],
  ['https://*.bücher.example', undefined, 'https://*.xn--bcher-kva.example', null],
  ['https://shop.*:443', undefined, 'https://shop.*:443', null],
  ['https://*:*', undefined, 'https://*:*', null],
  ['https://2130706433', undefined, 'https://127.0.0.1', null],
  ['http://nas.example', 'FD00::/64', 'http://nas.example', 'fd00::/64'],
  ['dock', undefined, 'dock', null],
])(
  'it writes the origin %s in the range %s as a contact is written',
  (name, range, origin, within) => {
    expect(normalizeOrigin({ name, within: range })).toStrictEqual({ origin, within });
  },
);
