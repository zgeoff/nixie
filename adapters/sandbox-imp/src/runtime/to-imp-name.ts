// The old sandboxes name theirs nixie-<hex>, so neither ever takes the other's name.
const NAME_PREFIX = 'nixie-sbx-';

// impd takes at most this many lowercase letters, digits and hyphens.
const NAME_LIMIT = 31;

// The same sandbox ID always gives the same imp name, whatever characters the ID holds.
export function toImpName(id: string): string {
  const hash = [0n, 1n]
    .map((seed) => Bun.hash.wyhash(id, seed).toString(16).padStart(16, '0'))
    .join('');

  return `${NAME_PREFIX}${hash.slice(0, NAME_LIMIT - NAME_PREFIX.length)}`;
}
