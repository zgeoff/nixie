import type { AddressCheck } from './make-address-check.ts';
import { parseIPAddress } from './parse-ip-address.ts';

export type ConnectAddress =
  | { readonly kind: 'connect'; readonly address: string }
  | { readonly kind: 'refused'; readonly reason: string };

// One address outside the check refuses the host, so an answer that mixes a public and a private
// address never connects.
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
    return { kind: 'refused', reason: `${host} resolves to ${refused}, which nixie may not reach` };
  }

  const ipv4 = addresses.find((address) => parseIPAddress(address)?.family === 4);

  return { kind: 'connect', address: ipv4 ?? first };
}
