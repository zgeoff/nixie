import type { RuntimeSpec } from '@heynixie/sandbox';

// A stored spec comes back from JSON, so its keys may come in another order.
export function isSameSpec(stored: RuntimeSpec, wanted: RuntimeSpec): boolean {
  const limits = ['vcpus', 'memoryMiB', 'diskMiB'] as const;

  return (
    stored.image === wanted.image &&
    limits.every((limit) => stored.limits[limit] === wanted.limits[limit]) &&
    stored.network === wanted.network
  );
}
