import type { IPAddress, IPRange } from './types.ts';

export function isInRange(address: IPAddress, range: IPRange): boolean {
  if (address.family !== range.family) {
    return false;
  }

  const shift = BigInt((range.family === 4 ? 32 : 128) - range.prefix);

  return address.value >> shift === range.base >> shift;
}
