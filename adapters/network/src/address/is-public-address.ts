import { findEmbeddedIPv4 } from './find-embedded-ipv4.ts';
import { isInRange } from './is-in-range.ts';
import { isInRanges } from './is-in-ranges.ts';
import { parseIPRange } from './parse-ip-range.ts';
import type { IPAddress } from './types.ts';

// RFC 6890's special-purpose ranges that never reach the global internet, with multicast, reserved
// and broadcast.
const ipv4NonPublic = [
  '0.0.0.0/8',
  '10.0.0.0/8',
  '100.64.0.0/10',
  '127.0.0.0/8',
  '169.254.0.0/16',
  '172.16.0.0/12',
  '192.0.0.0/24',
  '192.0.2.0/24',
  '192.88.99.0/24',
  '192.168.0.0/16',
  '198.18.0.0/15',
  '198.51.100.0/24',
  '203.0.113.0/24',
  '224.0.0.0/4',
  '240.0.0.0/4',
].map((range) => parseIPRange(range));

const ipv6GlobalUnicast = parseIPRange('2000::/3');

const ipv6NonPublic = [
  '2001:2::/48',
  '2001:10::/28',
  '2001:20::/28',
  '2001:db8::/32',
  '3fff::/20',
].map((range) => parseIPRange(range));

// Whether the address reaches the global internet. One that carries IPv4 addresses does when each of
// them does.
export function isPublicAddress(address: IPAddress): boolean {
  if (address.family === 4) {
    return !isInRanges(address, ipv4NonPublic);
  }

  if (isInRanges(address, ipv6NonPublic)) {
    return false;
  }

  const embedded = findEmbeddedIPv4(address.value);

  return embedded === null
    ? isInRange(address, ipv6GlobalUnicast)
    : embedded.every((value) => isPublicAddress({ family: 4, value }));
}
