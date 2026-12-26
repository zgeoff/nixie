import { parseIPAddress } from './parse-ip-address.ts';
import type { FindAddressRefusal } from './types.ts';

export type ConnectAddress =
  | { readonly kind: 'connect'; readonly address: string }

  // canClear: another lookup may find an address, so the same request may pass later.
  | { readonly kind: 'refused'; readonly reason: string; readonly canClear: boolean };

// One address that the rule refuses, refuses the host, so an answer that mixes a public and a
// private address never connects. A host with both families is reached on IPv4.
export function pickConnectAddress(
  host: string,
  addresses: readonly string[],
  findRefusal: FindAddressRefusal,
): ConnectAddress {
  const [first] = addresses;

  if (first === undefined) {
    return { kind: 'refused', reason: `${host} resolves to no address`, canClear: true };
  }

  for (const address of addresses) {
    const refusal = findRefusal(address);

    if (refusal !== null) {
      return {
        kind: 'refused',
        reason: `${host} resolves to ${address}, ${refusal}`,
        canClear: false,
      };
    }
  }

  const ipv4 = addresses.find((address) => parseIPAddress(address)?.family === 4);

  return { kind: 'connect', address: ipv4 ?? first };
}
