import { makeAddressCheck } from './make-address-check.ts';
import type { AddressRule } from './types.ts';

// The rule for a guest's requests: public addresses that are outside the denied ranges and are not
// this machine's own, which can change while nixie runs.
export function createGuestRule(
  deniedRanges: readonly string[],
  readOwnAddresses: () => readonly string[],
): AddressRule {
  const check = makeAddressCheck(deniedRanges);

  return {
    check: (address) => check(address) && makeAddressCheck(readOwnAddresses())(address),
    refusal: 'which is not a public address',
  };
}
