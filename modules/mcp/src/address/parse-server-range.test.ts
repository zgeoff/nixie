import { expect, test } from 'bun:test';
import { parseServerRange } from './parse-server-range.ts';

test.each([
  ['192.168.1.0/24', '192.168.1.0/24'],
  [' 192.168.1.77/24 ', '192.168.1.0/24'],
  ['FD00:0:0:0::/8', 'fd00::/8'],
  ['10.4.0.9/32', '10.4.0.9/32'],
  ['172.31.0.0/16', '172.31.0.0/16'],
  ['100.64.0.0/10', '100.64.0.0/10'],
])('it reads the range %p as %p', (text, within) => {
  expect(parseServerRange('https://garden.example', text)).toStrictEqual({
    kind: 'parsed',
    within,
  });
});

test.each([
  ['this machine', '127.0.0.0/8'],
  ['one address of this machine', '127.3.2.1/32'],
  ['every address', '0.0.0.0/0'],
  ['this machine and more', '126.0.0.0/7'],
  ['the addresses of a link', '169.254.7.0/24'],
  ['no address', '0.0.0.0/32'],
  ['this machine in IPv6', '::1/128'],
  ['this machine in IPv6, written in full', '0:0:0:0:0:0:0:1/128'],
  ['every IPv6 address', '::/0'],
  ['the addresses of a link in IPv6', 'fe80::/64'],
  ['this machine as IPv4 inside IPv6', '::ffff:127.0.0.1/128'],
  ['addresses of the internet', '8.8.8.0/24'],
  ['a private network and more', '192.0.0.0/8'],
  ['addresses of the internet in IPv6', '2001:db8::/32'],
  ['words', 'my network'],
  ['an address with no size', '192.168.1.4'],
])('it refuses %s', (_name, text) => {
  expect(parseServerRange('https://garden.example', text).kind).toBe('invalid');
});
