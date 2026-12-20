import type { SandboxRuntime } from '@heynixie/sandbox';
import type { ImpFeatures } from '../types.ts';

// The network access impd can hold an imp to: none only when it enforces egress, and public only
// when it also refuses a public imp the host's own addresses.
export function pickNetworks(features: ImpFeatures): SandboxRuntime['networks'] {
  if (!features.isEgressEnforced) {
    return [];
  }

  return features.hasPublicEgress ? ['none', 'public'] : ['none'];
}
