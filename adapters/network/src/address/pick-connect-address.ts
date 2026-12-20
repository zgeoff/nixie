import { parseIPAddress } from './parse-ip-address.ts';
import type { AddressCheck } from './types.ts';

export type ConnectAddress =
  | { readonly kind: 'connect'; readonly address: string }
  | { readonly kind: 'refused'; readonly reason: string };

// One address outside the check refuses the host, so an answer that mixes a public and a private
// address never connects. A host with both families is reached on IPv4.
export function pickConnectAddress(
  host: string,
  addresses: readonly string[],
  checkAddress: AddressCheck,
): ConnectAddress {
  const [first] = addresses;
  const refused = addresses.find((address) => !checkAddress(address));

  if (first === undefined) {
    return { kind: 'refused', reason: `${host} resolves to no address` };
  }

  if (refused !== undefined) {
    return {
      kind: 'refused',
      reason: `${host} resolves to ${refused}, which is not a public address`,
    };
  }

  const ipv4 = addresses.find((address) => parseIPAddress(address)?.family === 4);

  return { kind: 'connect', address: ipv4 ?? first };
}
