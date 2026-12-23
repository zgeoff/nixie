import { expect, test } from 'bun:test';
import { normalizeOrigin } from './normalize-origin.ts';

test.each([
  ['https://Shop.example:443', undefined, 'https://shop.example', null],
  ['https://*.Shop.example:8443', undefined, 'https://*.shop.example:8443', null],
  ['http://nas.example', 'FD00::/64', 'http://nas.example', 'fd00::/64'],
  ['dock', undefined, 'dock', null],
])(
  'it writes the origin %s in the range %s as a contact is written',
  (name, range, origin, within) => {
    expect(normalizeOrigin({ name, within: range })).toStrictEqual({ origin, within });
  },
);
