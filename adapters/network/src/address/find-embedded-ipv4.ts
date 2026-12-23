import { isInRange } from './is-in-range.ts';
import { parseIPRange } from './parse-ip-range.ts';
import type { IPRange } from './types.ts';

const low32 = (1n << 32n) - 1n;

const embeddings: readonly {
  readonly range: IPRange;
  readonly extract: (value: bigint) => readonly bigint[];
}[] = [
  { range: parseIPRange('::ffff:0:0/96'), extract: (value) => [value & low32] },

  { range: parseIPRange('::/96'), extract: (value) => [value & low32] },

  { range: parseIPRange('::ffff:0:0:0/96'), extract: (value) => [value & low32] },

  { range: parseIPRange('64:ff9b::/96'), extract: (value) => [value & low32] },

  { range: parseIPRange('2002::/16'), extract: (value) => [(value >> 80n) & low32] },

  // Teredo (RFC 4380) carries the server's address, and the client's address with every bit inverted.
  {
    range: parseIPRange('2001::/32'),
    extract: (value) => [(value >> 64n) & low32, ~value & low32],
  },
];

// The IPv4 addresses that an IPv6 address carries, or null when it carries none.
export function findEmbeddedIPv4(value: bigint): readonly bigint[] | null {
  const embedding = embeddings.find((form) => isInRange({ family: 6, value }, form.range));

  return embedding === undefined ? null : embedding.extract(value);
}
