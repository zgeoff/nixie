import { findEmbeddedIPv4 } from './find-embedded-ipv4.ts';
import { isInRange } from './is-in-range.ts';
import { isInRanges } from './is-in-ranges.ts';
import { isPublicAddress } from './is-public-address.ts';
import { parseIPAddress } from './parse-ip-address.ts';
import { parseIPRange } from './parse-ip-range.ts';
import { toNativeAddress } from './to-native-address.ts';
import type { FindAddressRefusal, IPAddress, IPRange } from './types.ts';

export interface AddressSettings {
  // The machine's own addresses, which only a local origin may resolve to.
  readonly hostAddresses: readonly string[];

  // What nixie never reaches, whatever else allows it.
  readonly deniedRanges: readonly string[];
}

export interface AddressedPlace {
  // Each range that the rules allowed the place in, with null for a public address.
  readonly within: readonly (string | null)[];

  // Whether the user listed the origin as one on this machine.
  readonly isLocal: boolean;

  // Whether the request is encrypted.
  readonly isSecure: boolean;
}

// The rule for the addresses of one place. Throws at once for a setting that is no range.
export function createAddressRules(
  settings: AddressSettings,
): (place: AddressedPlace) => FindAddressRefusal {
  const own = settings.hostAddresses.map((range) => parseNativeRange(range));
  const denied = settings.deniedRanges.map((range) => parseNativeRange(range));

  return (place) => {
    const ranges = place.within.filter((range) => range !== null);
    const parsedRanges = ranges.map((range) => parseIPRange(range));

    // Plain http to a local origin may carry a secret, so it never goes past this machine.
    const mayBePublic = place.within.includes(null) && (place.isSecure || !place.isLocal);

    const isAllowed = (address: IPAddress): boolean => {
      if (place.isLocal && isThisMachine(address, own)) {
        return true;
      }

      if (isInRanges(address, own)) {
        return false;
      }

      const isPublic = isPublicAddress(address);

      // Nor to a public address in a range, or past this machine for a local origin.
      const mayBeInRange = place.isSecure || (!place.isLocal && !isPublic);

      return (
        (mayBePublic && isPublic) ||
        (mayBeInRange &&
          isPrivateHost(address) &&
          parsedRanges.some((range) => isInRange(address, range)))
      );
    };

    const refusal = pickRefusal(place, ranges);

    return (text) => {
      const address = parseIPAddress(text);

      if (address !== null && isInRanges(address, denied)) {
        return 'which is in a denied range';
      }

      return address !== null && isAllowed(address) ? null : refusal;
    };
  };
}

// A range of IPv4 addresses that is written as IPv6 ones, as the range that a connection meets.
function parseNativeRange(text: string): IPRange {
  const range = parseIPRange(text);
  const native = toNativeAddress({ family: range.family, value: range.base });

  return native.family === range.family || range.prefix < 96
    ? range
    : { family: 4, base: native.value, prefix: range.prefix - 96 };
}

const LOOPBACK = ['127.0.0.0/8', '::1'].map((range) => parseIPRange(range));

// An IPv6 address that only carries one of ours goes through a translator, which is another machine.
function isThisMachine(address: IPAddress, own: readonly IPRange[]): boolean {
  const native = toNativeAddress(address);

  return [...own, ...LOOPBACK].some((range) => isInRange(native, range));
}

// The addresses that mean this machine, this link, a group or nothing, which no range may name.
const NO_HOST = [
  '0.0.0.0/8',
  '127.0.0.0/8',
  '169.254.0.0/16',
  '224.0.0.0/4',
  '240.0.0.0/4',
  '::',
  '::1',
  'fe80::/10',
  'ff00::/8',
].map((range) => parseIPRange(range));

// An IPv6 address that carries an IPv4 one is left out, because the IPv4 one has a range of its own.
function isPrivateHost(address: IPAddress): boolean {
  return (
    !isInRanges(address, NO_HOST) &&
    (address.family === 4 || findEmbeddedIPv4(address.value) === null)
  );
}

function pickRefusal(place: AddressedPlace, ranges: readonly string[]): string {
  if (place.within.includes(null)) {
    return place.isLocal && !place.isSecure
      ? 'which is not an address of this machine'
      : 'which is not a public address';
  }

  return `which is outside the range ${ranges.join(' or ')}`;
}
