import { expect, test } from 'bun:test';
import { parseRange } from './parse-range.ts';

test.each([
  ['192.168.1.0/24', '192.168.1.0/24'],
  ['192.168.1.20/24', '192.168.1.0/24'],
  ['192.168.1.20/32', '192.168.1.20/32'],
  ['10.77.200.9/12', '10.64.0.0/12'],
  ['10.0.0.1/0', '0.0.0.0/0'],
  ['fd00::1234/64', 'fd00::/64'],
  ['FD00:0:0::/64', 'fd00::/64'],
  ['fd12:3456:789a:bcde::1/44', 'fd12:3456:7890::/44'],
  ['fd00:1:2:3:4:5:6:7/128', 'fd00:1:2:3:4:5:6:7/128'],
])('it reads %s as the network %s', (written, range) => {
  expect(parseRange(written)).toBe(range);
});

test.each(['192.168.1.20', '192.168.1.0/33', 'fd00::/129', 'the lounge', ''])(
  'it reads no network in "%s"',
  (written) => {
    expect(parseRange(written)).toBeNull();
  },
);
