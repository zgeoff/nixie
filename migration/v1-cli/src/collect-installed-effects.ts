import { listOperations } from '@heynixie/kernel';
import type { NixieFeatures } from '@heynixie/nixie';

// The effects each operation the distribution installs declares, by operation name: every
// feature's and service's, and the kernel's own, such as kernel.withdraw.
export function collectInstalledEffects(
  built: Pick<NixieFeatures, 'features' | 'services'>,
): ReadonlyMap<string, readonly string[]> {
  return new Map(
    listOperations(built.features, built.services).map((listing) => [
      listing.operation,
      listing.effects,
    ]),
  );
}
