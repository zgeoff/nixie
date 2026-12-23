import { createAddressRules } from './create-address-rules.ts';
import type { AddressSettings } from './create-address-rules.ts';
import type { FindAddressRefusal } from './types.ts';

// The rule for a guest's requests: public addresses that are outside the denied ranges and are not
// this machine's own, which can change while nixie runs.
export function createGuestRule(
  settings: AddressSettings,
  readOwnAddresses: () => readonly string[],
): FindAddressRefusal {
  return (address) => {
    const findRefusal = createAddressRules({
      hostAddresses: [...settings.hostAddresses, ...readOwnAddresses()],
      deniedRanges: settings.deniedRanges,
    });

    return findRefusal({ within: [null], isLocal: false, isSecure: true })(address);
  };
}
