import { featureIDs } from '@heynixie/contract';
import type { FeatureID } from '@heynixie/contract';

// The parts of the deployment config that decide a feature. DeploymentConfig satisfies it.
export interface FeatureConfig {
  readonly computer?: unknown;
  readonly code?: unknown;
  readonly google?: unknown;
  readonly mcp?: unknown;
  readonly voice?: unknown;
  readonly devices?: unknown;
  readonly images: unknown;
  readonly reminders: unknown;
  readonly mail?: unknown;
  readonly phone?: unknown;
  readonly vault?: unknown;
  readonly wallet?: unknown;
  readonly coding?: unknown;
  readonly spendStop?: unknown;
  readonly search?: unknown;
  readonly listen?: unknown;
}

// The one place that works out which features a deployment has on, from its config. A feature with
// a section is on when its section is there.
export function listFeaturesOn(config: FeatureConfig): readonly FeatureID[] {
  const isOn: Record<FeatureID, boolean> = {
    computer: config.computer !== undefined,
    code: config.code !== undefined,
    devices: config.devices !== undefined,
    google: config.google !== undefined,
    mcp: config.mcp !== undefined,
    voice: config.voice !== undefined,
    images: config.images !== null,
    reminders: config.reminders !== null,
    mail: config.mail !== undefined,
    coding: config.coding !== undefined,
    spend: config.spendStop !== undefined,
    search: config.search !== undefined,
    listen: config.listen !== undefined,
    phone: config.phone !== undefined,
    vault: config.vault !== undefined,
    wallet: config.wallet !== undefined,
  };

  return featureIDs.filter((feature) => isOn[feature]);
}
