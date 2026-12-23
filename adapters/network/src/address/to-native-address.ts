import type { IPAddress } from './types.ts';

// An IPv4 address that is written as an IPv6 one, such as ::ffff:192.168.1.20, as the IPv4 address
// that a connection to it reaches.
export function toNativeAddress(address: IPAddress): IPAddress {
  return address.family === 6 && address.value >> 32n === 0xff_ffn
    ? { family: 4, value: address.value & 0xff_ff_ff_ffn }
    : address;
}
