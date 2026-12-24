import { listOperations } from '@heynixie/kernel';
import type { Nixie } from '@heynixie/nixie';

// The effects each operation the distribution installs declares, by operation name: every
// feature's and service's, and the kernel's own, such as kernel.withdraw.
export function collectInstalledEffects(
  plan: Pick<Nixie['plan'], 'features' | 'services'>,
): ReadonlyMap<string, readonly string[]> {
  return new Map(
    listOperations(plan.features, plan.services).map((listing) => [
      listing.operation,
      listing.effects,
    ]),
  );
}
