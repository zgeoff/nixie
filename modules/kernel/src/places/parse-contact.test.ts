import { expect, test } from 'bun:test';
import { parseContact } from './parse-contact.ts';

test.each([
  ['https://shop.example', 'https://shop.example'],
  ['https://SHOP.example', 'https://shop.example'],
  ['https://shop.example:443', 'https://shop.example'],
  ['https://shop.example:8443', 'https://shop.example:8443'],
  ['http://shop.example:80', 'http://shop.example'],
  ['wss://speech.example', 'https://speech.example'],
  ['wss://speech.example:443', 'https://speech.example'],
  ['ws://speech.example:9000', 'http://speech.example:9000'],
  ['https://[2001:db8::7]:8443', 'https://[2001:db8::7]:8443'],
])('it writes the contact %s as %s', (written, origin) => {
  expect(parseContact(written)).toStrictEqual({ kind: 'parsed', place: { origin, within: null } });
});

test('it keeps the range of a contact on a private network', () => {
  expect(
    parseContact({ origin: 'http://192.168.1.20:11434', within: '192.168.1.20/32' }),
  ).toStrictEqual({
    kind: 'parsed',
    place: { origin: 'http://192.168.1.20:11434', within: '192.168.1.20/32' },
  });
});

test('it writes an IPv6 range in its short form', () => {
  expect(parseContact({ origin: 'http://nas.example', within: 'FD00:0:0::/64' })).toStrictEqual({
    kind: 'parsed',
    place: { origin: 'http://nas.example', within: 'fd00::/64' },
  });
});

test.each([
  ['a path', 'https://shop.example/pay'],
  ['a slash at the end', 'https://shop.example/'],
  ['a query', 'https://shop.example?a=1'],
  ['a wildcard', 'https://*.shop.example'],
  ['a user', 'https://robin@shop.example'],
  ['a dot at the end of the host', 'https://shop.example.'],
  ['port 0', 'https://shop.example:0'],
  ['another scheme', 'ftp://shop.example'],
  ['no scheme', 'shop.example'],
  ['no host', 'https://'],
])('it refuses a contact with %s', (_name, written) => {
  expect(parseContact(written)).toStrictEqual({ kind: 'invalid', reason: expect.any(String) });
});

test.each(['192.168.1.20', '192.168.1.0/33', 'home/24', '192.168.1.0/24/8', 'fe80::1%eth0/64', ''])(
  'it refuses the range "%s"',
  (within) => {
    expect(parseContact({ origin: 'http://nas.example', within })).toStrictEqual({
      kind: 'invalid',
      reason: expect.any(String),
    });
  },
);
