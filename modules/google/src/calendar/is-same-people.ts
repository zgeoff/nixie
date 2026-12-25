import { toMailAddress } from '@heynixie/mail-text';

// Whether two lists name the same addresses, in any order and however each is written.
export function isSamePeople(left: readonly string[], right: readonly string[]): boolean {
  const first = new Set(left.map((address) => toMailAddress(address) ?? address));
  const second = new Set(right.map((address) => toMailAddress(address) ?? address));

  return first.size === second.size && first.isSubsetOf(second);
}
