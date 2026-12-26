import { findEmbeddedIPv4 } from './find-embedded-ipv4.ts';
import { isInRange } from './is-in-range.ts';
import type { IPAddress, IPRange } from './types.ts';

// Whether the address, or an IPv4 address that it carries, is in one of the ranges.
export function isInRanges(address: IPAddress, ranges: readonly IPRange[]): boolean {
  if (ranges.some((range) => isInRange(address, range))) {
    return true;
  }

  const embedded = address.family === 6 ? findEmbeddedIPv4(address.value) : null;

  return (embedded ?? []).some((value) => isInRanges({ family: 4, value }, ranges));
}
