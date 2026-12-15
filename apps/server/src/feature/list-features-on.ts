import { featureIDs } from '@heynixie/contract';
import type { FeatureID } from '@heynixie/contract';
import { serverFeatures } from './server-features';
import type { FeatureConfig } from './types';

type RegisteredID = (typeof serverFeatures.definitions)[number]['id'];

export function listFeaturesOn(config: FeatureConfig): readonly FeatureID[] {
  const isOn: Partial<Record<FeatureID, boolean>> = {
    computer: config.computer !== undefined,
    code: config.code !== undefined,
    devices: config.devices !== undefined,
    google: config.google !== undefined,
    mcp: config.mcp !== undefined,
    voice: config.voice !== undefined,
    images: config.images !== null,
    mail: config.mail !== undefined,
    coding: config.coding !== undefined,
    spend: config.spendStop !== undefined,
    search: config.search !== undefined,
    listen: config.listen !== undefined,
    vault: config.vault !== undefined,
  } satisfies Record<Exclude<FeatureID, RegisteredID>, boolean>;

  for (const feature of serverFeatures.definitions) {
    isOn[feature.id] = feature.isEnabled(config);
  }

  return featureIDs.filter((feature) => isOn[feature] === true);
}
