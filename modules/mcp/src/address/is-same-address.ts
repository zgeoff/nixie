import type { ServerAddress } from '../types.ts';

// Whether both are one place of one server. Each is in the one form that nixie keeps.
export function isSameAddress(one: ServerAddress, other: ServerAddress): boolean {
  return one.url === other.url && one.within === other.within;
}
