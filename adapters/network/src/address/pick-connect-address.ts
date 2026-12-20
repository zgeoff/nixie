import { parseIPAddress } from './parse-ip-address.ts';
import type { AddressRule } from './types.ts';

export type ConnectAddress =
  | { readonly kind: 'connect'; readonly address: string }
  | { readonly kind: 'refused'; readonly reason: string };

// One address outside the check refuses the host, so an answer that mixes a public and a private
// address never connects. A host with both families is reached on IPv4.
export function pickConnectAddress(
  host: string,
  addresses: readonly string[],
  rule: AddressRule,
): ConnectAddress {
  const [first] = addresses;
  const refused = addresses.find((address) => !rule.check(address));

  if (first === undefined) {
    return { kind: 'refused', reason: `${host} resolves to no address` };
  }

  if (refused !== undefined) {
    return {
      kind: 'refused',
      reason: `${host} resolves to ${refused}, ${rule.refusal}`,
    };
  }

  const ipv4 = addresses.find((address) => parseIPAddress(address)?.family === 4);

  return { kind: 'connect', address: ipv4 ?? first };
}
